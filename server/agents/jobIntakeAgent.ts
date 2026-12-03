import { type FunctionDeclaration, Type } from '@google/genai';
import { getGeminiClient, parseUrduNumber, resolveRelativeDate, TEXT_MODEL, withRetry } from '../geminiClient.ts';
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

export interface JobDraft {
  skill?: SkillId;
  customSkills?: CustomSkillEntry[];
  headcount?: number;
  city?: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  address?: string;
  localityHint?: string;
  date?: string; // YYYY-MM-DD
  startTime?: string;
  durationDays?: number;
  offeredWage?: number;
  notes?: string;
  confirmed?: boolean;
}

export interface JobIntakeInput {
  transcript: string;
  currentDraft: JobDraft;
  contractorCity: string;
  contractorProvince?: ProvinceId;
  language: 'ur' | 'en';
  actorUid: string;
}

export interface JobIntakeOutput {
  draft: JobDraft;
  missingFields: string[];
  readyForConfirmation: boolean;
  confirmed: boolean;
  replyUr: string;
  replyEn: string;
  needsRepeat: boolean;
}

const updateJobDraftTool: FunctionDeclaration = {
  name: 'updateJobDraft',
  description: 'Extracts structured daily-wage job details from a contractor voice utterance in Urdu, Roman Urdu, or English.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      skill: {
        type: Type.STRING,
        description: `Normalized skill ID from: ${VALID_SKILL_IDS.join(', ')}`,
      },
      customSkillText: {
        type: Type.STRING,
        description: 'Custom trade name if not among the 8 core skills (e.g., Solar fitter, False ceiling). Max 40 chars.',
      },
      headcount: { type: Type.NUMBER, description: 'Number of workers needed (1 to 50).' },
      city: { type: Type.STRING, description: 'Any city in Pakistan (e.g., Multan, Karachi, Lahore, Peshawar, Quetta, Islamabad, etc.).' },
      province: { type: Type.STRING, description: 'Province/region id if custom city: punjab, sindh, kp, balochistan, ict, ajk, gb.' },
      address: { type: Type.STRING, description: 'Optional full site address or landmark (e.g., ایم ڈی اے چوک کے پاس, Block 7 street 4).' },
      datePhrase: {
        type: Type.STRING,
        description: 'Date in YYYY-MM-DD or relative word like "kal", "parson", "aaj", "Monday".',
      },
      startTime: { type: Type.STRING, description: 'Start time such as "08:00" or "09:00".' },
      durationDays: { type: Type.NUMBER, description: 'Number of work days (default 1).' },
      offeredWage: { type: Type.NUMBER, description: 'Offered daily wage per worker in PKR.' },
      notes: { type: Type.STRING, description: 'Any extra instructions (tools, floor, site details).' },
      userConfirmed: {
        type: Type.BOOLEAN,
        description: 'True ONLY if all required fields are present AND contractor confirmed the read-back.',
      },
      lowConfidence: { type: Type.BOOLEAN, description: 'True if utterance was unclear.' },
      replyUr: {
        type: Type.STRING,
        description: 'Short, polite Urdu follow-up asking ONE missing required field, confirming custom skill/city, or reading back the full job.',
      },
      replyEn: {
        type: Type.STRING,
        description: 'Concise English equivalent of replyUr.',
      },
    },
    required: ['replyUr', 'replyEn'],
  },
};

function sanitizeJobDraft(
  prev: JobDraft,
  extracted: Record<string, unknown>,
  defaultCity: string,
  defaultProvince: ProvinceId | undefined,
  rawTranscript: string
): JobDraft {
  const next: JobDraft = {
    ...prev,
    customSkills: [...(prev.customSkills || [])],
    startTime: prev.startTime || '08:00',
    durationDays: prev.durationDays || 1,
    notes: prev.notes || '',
  };

  if (typeof extracted.skill === 'string') {
    const s = normalizeSkill(extracted.skill);
    if (s) next.skill = s;
  } else if (!next.skill) {
    for (const sk of SKILL_TAXONOMY) {
      if (sk.synonyms.some((syn) => rawTranscript.toLowerCase().includes(syn.toLowerCase()))) {
        next.skill = sk.id;
        break;
      }
    }
  }

  if (typeof extracted.customSkillText === 'string' && extracted.customSkillText.trim()) {
    const sanitized = sanitizeCustomSkillInput(
      extracted.customSkillText,
      next.skill ? [next.skill] : [],
      next.customSkills
    );
    if (sanitized.ok && (next.customSkills?.length || 0) < 2) {
      const mapped = heuristicMapCustomSkill(sanitized.text);
      next.customSkills = [
        ...(next.customSkills || []),
        {
          id: sanitized.id,
          text: sanitized.text,
          normalizedKey: sanitized.normalizedKey,
          mappedSkillId: mapped,
          isCustom: true,
        },
      ];
      if (!next.skill) next.skill = mapped || 'helper';
    }
  }

  if (typeof extracted.headcount === 'number' && Number.isFinite(extracted.headcount)) {
    next.headcount = Math.max(1, Math.min(50, Math.round(extracted.headcount)));
  }

  if (typeof extracted.city === 'string' && extracted.city.trim()) {
    const resolved = resolveCityFromTextOrSpeech(extracted.city);
    if (resolved.city) {
      next.city = resolved.city.en;
      next.cityId = resolved.city.id;
      next.province = resolved.city.province;
      next.customCity = null;
    } else {
      const norm = normalizeCityValue(
        extracted.city,
        typeof extracted.province === 'string' ? extracted.province : defaultProvince
      );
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
    } else {
      const fallback = normalizeCityValue(defaultCity, defaultProvince);
      next.city = fallback.city;
      next.cityId = fallback.cityId;
      next.province = fallback.province;
      next.customCity = fallback.customCity || null;
    }
  }

  if (typeof extracted.address === 'string' && extracted.address.trim()) {
    const cleanAddr = sanitizeAddressText(extracted.address);
    if (cleanAddr) {
      next.address = cleanAddr;
      next.localityHint = extractLocalityHintFromAddress(cleanAddr);
    }
  }

  if (typeof extracted.datePhrase === 'string' && extracted.datePhrase.trim()) {
    next.date = resolveRelativeDate(extracted.datePhrase);
  } else if (!next.date && /\b(aaj|kal|parson|today|tomorrow)\b|آج|کل|پرسوں/i.test(rawTranscript)) {
    next.date = resolveRelativeDate(rawTranscript);
  }

  if (typeof extracted.startTime === 'string' && extracted.startTime.trim()) {
    next.startTime = extracted.startTime.trim().slice(0, 15);
  }

  if (typeof extracted.durationDays === 'number' && Number.isFinite(extracted.durationDays)) {
    next.durationDays = Math.max(1, Math.min(90, Math.round(extracted.durationDays)));
  }

  const parsedNum = parseUrduNumber(rawTranscript);
  if (typeof extracted.offeredWage === 'number' && Number.isFinite(extracted.offeredWage)) {
    next.offeredWage = Math.max(800, Math.min(25000, Math.round(extracted.offeredWage)));
  } else if (!next.offeredWage && parsedNum && parsedNum >= 800 && parsedNum <= 25000) {
    next.offeredWage = parsedNum;
  }

  if (typeof extracted.notes === 'string' && extracted.notes.trim()) {
    next.notes = extracted.notes.trim().slice(0, 400);
  }

  return next;
}

function getMissingJobFields(draft: JobDraft): string[] {
  const missing: string[] = [];
  if (!draft.skill && (!draft.customSkills || draft.customSkills.length === 0)) missing.push('skill');
  if (!draft.headcount) missing.push('headcount');
  if (!draft.city) missing.push('city');
  if (!draft.date) missing.push('date');
  if (!draft.offeredWage) missing.push('offeredWage');
  return missing;
}

export async function runJobIntakeAgent(input: JobIntakeInput): Promise<JobIntakeOutput> {
  const ai = getGeminiClient();
  const todayIso = new Date().toISOString().slice(0, 10);
  const skillReference = SKILL_TAXONOMY.map((s) => `${s.id} (${s.synonyms.slice(0, 4).join(', ')})`).join('; ');

  const systemInstruction = `You are the Job Intake Agent for "E Mazdoor Center" across all of Pakistan.
Today's date is ${todayIso}.
Contractor's default city: ${input.contractorCity}.
Current job draft JSON: ${JSON.stringify(input.currentDraft)}.
Core skills: ${skillReference}.

Rules:
1. Extract all fields mentioned by the contractor into updateJobDraft.
   Example: "کل ملتان میں دو راج مستری چاہییں، ایم ڈی اے چوک کے پاس، ساڑھے تین ہزار روپے روزانہ"
   -> skill=mason, headcount=2, city=Multan, address="ایم ڈی اے چوک کے پاس", datePhrase=kal, offeredWage=3500.
2. If the contractor speaks a skill not in the 8 core skills, capture it in customSkillText and confirm ("میں نے '<skill>' لکھا ہے، ٹھیک ہے؟").
3. Cities from all of Pakistan are supported. Address is OPTIONAL.
4. Required fields: skill (or customSkillText), headcount, city, date, offeredWage. (Default startTime="08:00", durationDays=1).
5. If any required field is missing, ask ONLY ONE short follow-up question in Urdu.
6. Once all required fields are filled, read back ALL details including numbers in Urdu and ask "ٹھیک ہے؟ کام پوسٹ کر دوں؟".
7. Set userConfirmed=true ONLY when all required fields are filled and contractor confirms ("haan", "theek hai", "post karo", "yes").
8. Understand Urdu numbers ("saarhe teen hazaar" = 3500, "do hazaar" = 2000).`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: TEXT_MODEL,
      contents: `Contractor said: "${input.transcript}"`,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: [updateJobDraftTool] }],
      },
    })
  );

  const call = response.functionCalls?.find((fc) => fc.name === 'updateJobDraft');
  const args = (call?.args ?? {}) as Record<string, unknown>;

  const updatedDraft = sanitizeJobDraft(
    input.currentDraft,
    args,
    input.contractorCity,
    input.contractorProvince,
    input.transcript
  );
  const missingFields = getMissingJobFields(updatedDraft);
  const readyForConfirmation = missingFields.length === 0;
  const confirmed = readyForConfirmation && Boolean(args.userConfirmed);
  updatedDraft.confirmed = confirmed;

  const cityUr = getLocalizedCityName(updatedDraft.city, 'ur', updatedDraft.province);
  const cityEn = getLocalizedCityName(updatedDraft.city, 'en', updatedDraft.province);
  const skillLabel = updatedDraft.customSkills?.[0]?.text || updatedDraft.skill || 'worker';

  const fallbackUr = readyForConfirmation
    ? `کام کی تفصیل: ${updatedDraft.headcount} ${skillLabel}، شہر ${cityUr}${updatedDraft.address ? `، پتہ ${updatedDraft.address}` : ''}، تاریخ ${updatedDraft.date}، وقت ${updatedDraft.startTime}، دیہاڑی ${updatedDraft.offeredWage} روپے روزانہ۔ کیا یہ ٹھیک ہے؟`
    : 'براہ کرم کام کی مزید تفصیل بتائیں۔';

  const fallbackEn = readyForConfirmation
    ? `Job summary: ${updatedDraft.headcount} ${skillLabel}(s) in ${cityEn}${updatedDraft.address ? ` (${updatedDraft.address})` : ''} on ${updatedDraft.date} at ${updatedDraft.startTime}, Rs ${updatedDraft.offeredWage}/day. Confirm to post?`
    : 'Please share the remaining job detail.';

  const replyUr = typeof args.replyUr === 'string' && args.replyUr.trim() ? args.replyUr.trim() : fallbackUr;
  const replyEn = typeof args.replyEn === 'string' && args.replyEn.trim() ? args.replyEn.trim() : fallbackEn;

  addAgentLog({
    agentName: 'JobIntakeAgent',
    action: confirmed ? 'confirm_job_post' : 'extract_job_post',
    inputSummary: `Contractor said: "${input.transcript.slice(0, 120)}"`,
    outputSummary: confirmed
      ? `Confirmed job: ${updatedDraft.headcount}x ${skillLabel} @ Rs ${updatedDraft.offeredWage} in ${updatedDraft.city} on ${updatedDraft.date}`
      : `Extracted skill=${skillLabel}, missing=[${missingFields.join(',')}]`,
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
    needsRepeat: Boolean(args.lowConfidence),
  };
}
