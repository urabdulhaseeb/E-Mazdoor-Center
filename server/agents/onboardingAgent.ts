import { type FunctionDeclaration, Type } from '@google/genai';
import { getGeminiClient, parseUrduNumber, TEXT_MODEL, withRetry } from '../geminiClient.ts';
import {
  getLocalizedCityName,
  heuristicMapCustomSkill,
  normalizeCityValue,
  normalizeSkill,
  resolveCityFromTextOrSpeech,
  sanitizeCustomSkillInput,
  SKILL_TAXONOMY,
  type ProvinceId,
  type SkillId,
  VALID_SKILL_IDS,
} from '../../shared/taxonomy.ts';
import { extractLocalityHintFromAddress, sanitizeAddressText } from '../../shared/marketplace.ts';
import type { CustomCityInfo, CustomSkillEntry } from '../../shared/types.ts';
import { addAgentLog } from '../store.ts';

export interface WorkerDraft {
  displayName?: string;
  skills: SkillId[];
  customSkills?: CustomSkillEntry[];
  experienceYears?: number;
  city?: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  address?: string;
  localityHint?: string;
  wageMin?: number;
  wageMax?: number;
  availability: string[];
  confirmed?: boolean;
}

export interface OnboardingInput {
  transcript: string;
  currentDraft: WorkerDraft;
  workerName: string;
  language: 'ur' | 'en';
  actorUid: string;
}

export interface OnboardingOutput {
  draft: WorkerDraft;
  missingFields: string[];
  readyForConfirmation: boolean;
  confirmed: boolean;
  replyUr: string;
  replyEn: string;
  needsRepeat: boolean;
}

const updateWorkerProfileDraftTool: FunctionDeclaration = {
  name: 'updateWorkerProfileDraft',
  description: 'Extracts or corrects structured worker profile fields from Urdu, Roman Urdu, or English speech.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      displayName: { type: Type.STRING, description: 'Worker full name if mentioned or corrected.' },
      skills: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: `Normalized skill IDs from: ${VALID_SKILL_IDS.join(', ')}. Include all mentioned core skills.`,
      },
      customSkillText: {
        type: Type.STRING,
        description: 'Any skill not in the 8 core skills, preserved in the worker’s own wording (max 40 chars).',
      },
      experienceYears: { type: Type.NUMBER, description: 'Years of work experience (0 to 50).' },
      city: { type: Type.STRING, description: 'City in Pakistan (e.g., Karachi, Lahore, Multan, Peshawar, Quetta, Islamabad, Gilgit, Muzaffarabad, etc.).' },
      province: { type: Type.STRING, description: 'Optional province/region if city is custom: punjab, sindh, kp, balochistan, ict, ajk, gb.' },
      address: { type: Type.STRING, description: 'Optional full residential address or nearby locality/landmark if mentioned.' },
      wageMin: { type: Type.NUMBER, description: 'Minimum acceptable daily wage in PKR (e.g., 2500).' },
      wageMax: { type: Type.NUMBER, description: 'Expected/target daily wage in PKR (e.g., 3500).' },
      availability: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Days available, e.g. ["daily"] or ["Mon","Tue","Wed","Thu","Fri","Sat"].',
      },
      userConfirmed: {
        type: Type.BOOLEAN,
        description: 'True ONLY if the user explicitly confirmed the read-back summary (e.g. "haan", "theek hai", "ji", "yes", "ok", "save karo").',
      },
      lowConfidence: {
        type: Type.BOOLEAN,
        description: 'True if transcript was noisy, garbled, or unintelligible.',
      },
      replyUr: {
        type: Type.STRING,
        description: 'Short, polite, clear Urdu response asking ONE next question, confirming an added custom skill/city, or reading back the full profile.',
      },
      replyEn: {
        type: Type.STRING,
        description: 'Short, polite English equivalent of replyUr.',
      },
    },
    required: ['replyUr', 'replyEn'],
  },
};

function sanitizeWorkerDraft(
  prev: WorkerDraft,
  extracted: Record<string, unknown>,
  fallbackName: string,
  rawTranscript: string
): { draft: WorkerDraft; addedCustomSkillText?: string } {
  const next: WorkerDraft = {
    displayName: prev.displayName || fallbackName,
    skills: [...(prev.skills || [])],
    customSkills: [...(prev.customSkills || [])],
    experienceYears: prev.experienceYears,
    city: prev.city,
    cityId: prev.cityId,
    province: prev.province,
    customCity: prev.customCity ?? null,
    address: prev.address || '',
    localityHint: prev.localityHint || '',
    wageMin: prev.wageMin,
    wageMax: prev.wageMax,
    availability: [...(prev.availability || [])],
    confirmed: Boolean(prev.confirmed),
  };

  if (typeof extracted.displayName === 'string' && extracted.displayName.trim().length >= 2) {
    next.displayName = extracted.displayName.trim().slice(0, 100);
  }

  if (Array.isArray(extracted.skills) && extracted.skills.length > 0) {
    const normalized = extracted.skills
      .map((s) => normalizeSkill(String(s)))
      .filter((s): s is SkillId => s !== null);
    if (normalized.length > 0) {
      next.skills = Array.from(new Set([...next.skills, ...normalized])).slice(0, 8);
    }
  } else if (next.skills.length === 0) {
    for (const sk of SKILL_TAXONOMY) {
      if (sk.synonyms.some((syn) => rawTranscript.toLowerCase().includes(syn.toLowerCase()))) {
        next.skills.push(sk.id);
      }
    }
    next.skills = Array.from(new Set(next.skills)).slice(0, 8);
  }

  let addedCustomSkillText: string | undefined;
  if (typeof extracted.customSkillText === 'string' && extracted.customSkillText.trim()) {
    const sanitized = sanitizeCustomSkillInput(extracted.customSkillText, next.skills, next.customSkills);
    if (sanitized.ok && (next.customSkills?.length || 0) < 3) {
      const entry: CustomSkillEntry = {
        id: sanitized.id,
        text: sanitized.text,
        normalizedKey: sanitized.normalizedKey,
        mappedSkillId: heuristicMapCustomSkill(sanitized.text),
        isCustom: true,
      };
      next.customSkills = [...(next.customSkills || []), entry];
      addedCustomSkillText = entry.text;
    }
  }

  if (typeof extracted.experienceYears === 'number' && Number.isFinite(extracted.experienceYears)) {
    next.experienceYears = Math.max(0, Math.min(50, Math.round(extracted.experienceYears)));
  }

  if (typeof extracted.city === 'string' && extracted.city.trim()) {
    const spokenMatch = resolveCityFromTextOrSpeech(extracted.city);
    if (spokenMatch.city) {
      next.city = spokenMatch.city.en;
      next.cityId = spokenMatch.city.id;
      next.province = spokenMatch.city.province;
      next.customCity = null;
    } else {
      const norm = normalizeCityValue(extracted.city, typeof extracted.province === 'string' ? extracted.province : undefined);
      next.city = norm.city;
      next.cityId = norm.cityId;
      next.province = norm.province;
      next.customCity = norm.customCity || null;
    }
  } else if (!next.city) {
    const transcriptCity = resolveCityFromTextOrSpeech(rawTranscript);
    if (transcriptCity.city) {
      next.city = transcriptCity.city.en;
      next.cityId = transcriptCity.city.id;
      next.province = transcriptCity.city.province;
      next.customCity = null;
    }
  }

  if (typeof extracted.address === 'string' && extracted.address.trim()) {
    const cleanAddr = sanitizeAddressText(extracted.address);
    if (cleanAddr) {
      next.address = cleanAddr;
      next.localityHint = extractLocalityHintFromAddress(cleanAddr);
    }
  }

  const parsedNum = parseUrduNumber(rawTranscript);
  if (typeof extracted.wageMin === 'number' && Number.isFinite(extracted.wageMin)) {
    next.wageMin = Math.max(800, Math.min(20000, Math.round(extracted.wageMin)));
  } else if (!next.wageMin && parsedNum && parsedNum >= 800 && parsedNum <= 20000) {
    next.wageMin = parsedNum;
  }

  if (typeof extracted.wageMax === 'number' && Number.isFinite(extracted.wageMax)) {
    next.wageMax = Math.max(next.wageMin || 800, Math.min(25000, Math.round(extracted.wageMax)));
  } else if (next.wageMin && !next.wageMax) {
    next.wageMax = Math.min(25000, next.wageMin + 600);
  }

  if (next.wageMin && next.wageMax && next.wageMax < next.wageMin) {
    next.wageMax = next.wageMin + 500;
  }

  if (Array.isArray(extracted.availability) && extracted.availability.length > 0) {
    next.availability = extracted.availability.map((v) => String(v).trim().slice(0, 20)).filter(Boolean).slice(0, 7);
  }

  return { draft: next, addedCustomSkillText };
}

function findMissingWorkerFields(draft: WorkerDraft): string[] {
  const missing: string[] = [];
  if ((!draft.skills || draft.skills.length === 0) && (!draft.customSkills || draft.customSkills.length === 0)) {
    missing.push('skills');
  }
  if (draft.experienceYears === undefined || draft.experienceYears === null) missing.push('experienceYears');
  if (!draft.city) missing.push('city');
  if (!draft.wageMin) missing.push('wageMin');
  if (!draft.availability || draft.availability.length === 0) missing.push('availability');
  return missing;
}

export async function runOnboardingAgent(input: OnboardingInput): Promise<OnboardingOutput> {
  const ai = getGeminiClient();

  const skillReference = SKILL_TAXONOMY.map((s) => `${s.id} (${s.synonyms.slice(0, 4).join(', ')})`).join('; ');
  const systemInstruction = `You are the Onboarding Agent for "E Mazdoor Center" across all of Pakistan.
You help daily-wage workers build their profile in simple, respectful everyday Urdu (plus English translation).
You understand Urdu, Roman Urdu, mixed Urdu-English, and Urdu number words ("do hazar paanch sau" = 2500, "saarhe teen hazaar" = 3500).
Allowed core skills: ${skillReference}.
If the worker names a skill outside those 8 (e.g., solar fitter, gypsum ceiling, AC technician, boring mistri), extract it into customSkillText and confirm in Urdu: "میں نے '<skill>' لکھا ہے، ٹھیک ہے؟".
Cities supported: ANY city across all of Pakistan (Punjab, Sindh, KP, Balochistan, Islamabad, AJK, Gilgit-Baltistan) or a custom city name.
Address is OPTIONAL: if mentioned (house/street/block/locality/landmark), capture in address; never force it.
Current worker draft JSON: ${JSON.stringify(input.currentDraft)}
Worker registered name: ${input.workerName}.

Rules:
1. ALWAYS call updateWorkerProfileDraft with extracted or corrected fields.
2. Required fields: skills (or customSkillText), experienceYears, city, wageMin, availability.
3. Ask ONLY ONE short question at a time if a required field is missing.
4. Once required fields are filled, read back ALL details clearly in Urdu and ask "ٹھیک ہے؟ محفوظ کر دوں؟"
5. Set userConfirmed=true ONLY when required fields are filled AND user says yes/haan/theek hai/done.
6. If transcript is noisy or empty, set lowConfidence=true and politely ask to repeat.`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: TEXT_MODEL,
      contents: `Worker said: "${input.transcript}"`,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: [updateWorkerProfileDraftTool] }],
      },
    })
  );

  const call = response.functionCalls?.find((fc) => fc.name === 'updateWorkerProfileDraft');
  const args = (call?.args ?? {}) as Record<string, unknown>;

  const { draft: updatedDraft, addedCustomSkillText } = sanitizeWorkerDraft(
    input.currentDraft,
    args,
    input.workerName,
    input.transcript
  );
  const missingFields = findMissingWorkerFields(updatedDraft);
  const readyForConfirmation = missingFields.length === 0;
  const confirmed = readyForConfirmation && Boolean(args.userConfirmed);
  updatedDraft.confirmed = confirmed;

  const needsRepeat = Boolean(args.lowConfidence) && missingFields.length > 0 && input.transcript.trim().length < 3;
  const cityUr = getLocalizedCityName(updatedDraft.city, 'ur', updatedDraft.province);
  const cityEn = getLocalizedCityName(updatedDraft.city, 'en', updatedDraft.province);
  const skillSummary = [
    ...updatedDraft.skills,
    ...(updatedDraft.customSkills || []).map((c) => c.text),
  ].join(', ');

  const fallbackReadbackUr = addedCustomSkillText
    ? `میں نے '${addedCustomSkillText}' لکھا ہے، ٹھیک ہے؟`
    : readyForConfirmation
      ? `آپ کی پروفائل: نام ${updatedDraft.displayName}، ہنر ${skillSummary}، تجربہ ${updatedDraft.experienceYears} سال، شہر ${cityUr}${updatedDraft.address ? `، پتہ ${updatedDraft.address}` : ''}، دیہاڑی ${updatedDraft.wageMin} سے ${updatedDraft.wageMax} روپے۔ کیا یہ ٹھیک ہے؟`
      : 'براہ کرم اپنا ہنر، تجربہ، شہر اور دیہاڑی بتائیں۔';

  const fallbackReadbackEn = addedCustomSkillText
    ? `I recorded '${addedCustomSkillText}' as your skill, is that right?`
    : readyForConfirmation
      ? `Profile summary: ${updatedDraft.displayName}, skills: ${skillSummary}, ${updatedDraft.experienceYears} years experience, ${cityEn}${updatedDraft.address ? `, ${updatedDraft.address}` : ''}, daily wage Rs ${updatedDraft.wageMin}–${updatedDraft.wageMax}. Is this correct?`
      : 'Please share your skill, experience, city, and expected daily wage.';

  const replyUr = typeof args.replyUr === 'string' && args.replyUr.trim() ? args.replyUr.trim() : fallbackReadbackUr;
  const replyEn = typeof args.replyEn === 'string' && args.replyEn.trim() ? args.replyEn.trim() : fallbackReadbackEn;

  addAgentLog({
    agentName: 'OnboardingAgent',
    action: confirmed ? 'confirm_worker_profile' : 'extract_worker_profile',
    inputSummary: `Transcript: "${input.transcript.slice(0, 120)}"`,
    outputSummary: confirmed
      ? `Confirmed profile: ${skillSummary} in ${updatedDraft.city}, ${updatedDraft.experienceYears}y`
      : `Extracted skills=[${skillSummary}], missing=[${missingFields.join(',')}]`,
    relatedId: input.actorUid,
    actorUid: input.actorUid,
  });

  return {
    draft: updatedDraft,
    missingFields,
    readyForConfirmation,
    confirmed,
    replyUr,
    replyEn,
    needsRepeat,
  };
}
