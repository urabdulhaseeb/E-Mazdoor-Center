import { type FunctionDeclaration, Type } from '@google/genai';
import { getGeminiClient, parseUrduNumber, TEXT_MODEL, withRetry } from '../geminiClient.ts';
import { normalizeArea, normalizeCity, normalizeSkill, SKILL_TAXONOMY, type SkillId, VALID_SKILL_IDS } from '../../shared/taxonomy.ts';
import { addAgentLog } from '../store.ts';

export interface WorkerDraft {
  displayName?: string;
  skills: SkillId[];
  experienceYears?: number;
  area?: string;
  city?: 'Karachi' | 'Lahore';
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
        description: `Normalized skill IDs from: ${VALID_SKILL_IDS.join(', ')}. Include all mentioned skills.`,
      },
      experienceYears: { type: Type.NUMBER, description: 'Years of work experience (0 to 50).' },
      area: { type: Type.STRING, description: 'Neighborhood/area in Karachi or Lahore (e.g., Gulshan-e-Iqbal, Gulberg).' },
      city: { type: Type.STRING, description: 'City: Karachi or Lahore.' },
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
        description: 'Short, polite, clear Urdu response (in Roman Urdu / Urdu script friendly phrasing) asking ONE next question, or reading back the full profile and asking "Theek hai?".',
      },
      replyEn: {
        type: Type.STRING,
        description: 'Short, polite English equivalent of replyUr.',
      },
    },
    required: ['replyUr', 'replyEn'],
  },
};

function sanitizeWorkerDraft(prev: WorkerDraft, extracted: Record<string, unknown>, fallbackName: string, rawTranscript: string): WorkerDraft {
  const next: WorkerDraft = {
    displayName: prev.displayName || fallbackName,
    skills: [...(prev.skills || [])],
    experienceYears: prev.experienceYears,
    area: prev.area,
    city: prev.city,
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
    // Secondary synonym scan over raw transcript
    for (const sk of SKILL_TAXONOMY) {
      if (sk.synonyms.some((syn) => rawTranscript.toLowerCase().includes(syn.toLowerCase()))) {
        next.skills.push(sk.id);
      }
    }
    next.skills = Array.from(new Set(next.skills)).slice(0, 8);
  }

  if (typeof extracted.experienceYears === 'number' && Number.isFinite(extracted.experienceYears)) {
    next.experienceYears = Math.max(0, Math.min(50, Math.round(extracted.experienceYears)));
  }

  if (typeof extracted.city === 'string' && extracted.city.trim()) {
    next.city = normalizeCity(extracted.city);
  }

  if (typeof extracted.area === 'string' && extracted.area.trim()) {
    const loc = normalizeArea(extracted.area, next.city);
    next.area = loc.area;
    next.city = loc.city;
  }

  const parsedNum = parseUrduNumber(rawTranscript);
  if (typeof extracted.wageMin === 'number' && Number.isFinite(extracted.wageMin)) {
    const clamped = Math.max(800, Math.min(20000, Math.round(extracted.wageMin)));
    next.wageMin = clamped;
  } else if (!next.wageMin && parsedNum && parsedNum >= 800 && parsedNum <= 20000) {
    next.wageMin = parsedNum;
  }

  if (typeof extracted.wageMax === 'number' && Number.isFinite(extracted.wageMax)) {
    const clamped = Math.max(next.wageMin || 800, Math.min(25000, Math.round(extracted.wageMax)));
    next.wageMax = clamped;
  } else if (next.wageMin && !next.wageMax) {
    next.wageMax = Math.min(25000, next.wageMin + 600);
  }

  if (next.wageMin && next.wageMax && next.wageMax < next.wageMin) {
    next.wageMax = next.wageMin + 500;
  }

  if (Array.isArray(extracted.availability) && extracted.availability.length > 0) {
    next.availability = extracted.availability.map((v) => String(v).trim().slice(0, 20)).filter(Boolean).slice(0, 7);
  }

  return next;
}

function findMissingWorkerFields(draft: WorkerDraft): string[] {
  const missing: string[] = [];
  if (!draft.skills || draft.skills.length === 0) missing.push('skills');
  if (draft.experienceYears === undefined || draft.experienceYears === null) missing.push('experienceYears');
  if (!draft.area || !draft.city) missing.push('area');
  if (!draft.wageMin) missing.push('wageMin');
  if (!draft.availability || draft.availability.length === 0) missing.push('availability');
  return missing;
}

export async function runOnboardingAgent(input: OnboardingInput): Promise<OnboardingOutput> {
  const ai = getGeminiClient();

  const skillReference = SKILL_TAXONOMY.map((s) => `${s.id} (${s.synonyms.slice(0, 4).join(', ')})`).join('; ');
  const systemInstruction = `You are the Onboarding Agent for "E Mazdoor Center" in Pakistan.
You help daily-wage workers build their profile strictly by voice in simple, respectful, everyday Urdu (and provide an English translation).
You understand Urdu, Roman Urdu, mixed Urdu-English, and Urdu number words ("do hazar paanch sau" = 2500, "saarhe teen hazaar" = 3500, "dhai hazar" = 2500).
Allowed normalized skills: ${skillReference}.
Cities supported: Karachi and Lahore.
Current worker draft JSON: ${JSON.stringify(input.currentDraft)}
Worker registered name: ${input.workerName}.

Rules:
1. ALWAYS call the function updateWorkerProfileDraft with any newly extracted OR corrected fields.
2. Support corrections explicitly (e.g., "nahi, 4 saal nahi, 6 saal" -> update experienceYears to 6).
3. If fields are missing, ask ONLY ONE short, simple question at a time in Urdu (e.g., skills -> experience -> area & city -> daily wage -> available days).
4. Once all required fields (skills, experienceYears, area, city, wageMin, availability) are filled, read back ALL details clearly in Urdu (including numbers!) and ask "Theek hai? Save kar doon?"
5. Set userConfirmed=true ONLY when all fields are already filled AND the user says yes/haan/theek hai/done.
6. If the transcript is noisy or empty, set lowConfidence=true and politely ask them to repeat.`;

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

  const updatedDraft = sanitizeWorkerDraft(input.currentDraft, args, input.workerName, input.transcript);
  const missingFields = findMissingWorkerFields(updatedDraft);
  const readyForConfirmation = missingFields.length === 0;
  const confirmed = readyForConfirmation && Boolean(args.userConfirmed);
  updatedDraft.confirmed = confirmed;

  const needsRepeat = Boolean(args.lowConfidence) && missingFields.length > 0 && input.transcript.trim().length < 3;

  const fallbackReadbackUr = readyForConfirmation
    ? `آپ کی پروفائل: نام ${updatedDraft.displayName}، ہنر ${updatedDraft.skills.join(', ')}، تجربہ ${updatedDraft.experienceYears} سال، علاقہ ${updatedDraft.area} (${updatedDraft.city})، دیہاڑی ${updatedDraft.wageMin} سے ${updatedDraft.wageMax} روپے، دستیابی ${updatedDraft.availability.join(', ')}۔ کیا یہ ٹھیک ہے؟`
    : 'براہ کرم اپنا کام، تجربہ، علاقہ اور دیہاڑی بتائیں۔';

  const fallbackReadbackEn = readyForConfirmation
    ? `Profile summary: ${updatedDraft.displayName}, skills: ${updatedDraft.skills.join(', ')}, ${updatedDraft.experienceYears} years experience, ${updatedDraft.area} (${updatedDraft.city}), daily wage Rs ${updatedDraft.wageMin}–${updatedDraft.wageMax}, available: ${updatedDraft.availability.join(', ')}. Is this correct?`
    : 'Please share your skill, experience, area, and expected daily wage.';

  const replyUr = typeof args.replyUr === 'string' && args.replyUr.trim() ? args.replyUr.trim() : fallbackReadbackUr;
  const replyEn = typeof args.replyEn === 'string' && args.replyEn.trim() ? args.replyEn.trim() : fallbackReadbackEn;

  addAgentLog({
    agentName: 'OnboardingAgent',
    action: confirmed ? 'confirm_worker_profile' : 'extract_worker_profile',
    inputSummary: `Transcript: "${input.transcript.slice(0, 120)}"`,
    outputSummary: confirmed
      ? `Confirmed profile: ${updatedDraft.skills.join('/')} in ${updatedDraft.area}, ${updatedDraft.experienceYears}y`
      : `Extracted skills=[${updatedDraft.skills.join(',')}], missing=[${missingFields.join(',')}]`,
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
