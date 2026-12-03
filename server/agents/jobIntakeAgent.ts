import { type FunctionDeclaration, Type } from '@google/genai';
import { getGeminiClient, parseUrduNumber, resolveRelativeDate, TEXT_MODEL, withRetry } from '../geminiClient.ts';
import { normalizeArea, normalizeCity, normalizeSkill, SKILL_TAXONOMY, type SkillId, VALID_SKILL_IDS } from '../../shared/taxonomy.ts';
import { addAgentLog } from '../store.ts';

export interface JobDraft {
  skill?: SkillId;
  headcount?: number;
  area?: string;
  city?: 'Karachi' | 'Lahore';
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
  contractorCity: 'Karachi' | 'Lahore';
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
      headcount: { type: Type.NUMBER, description: 'Number of workers needed (1 to 50).' },
      area: { type: Type.STRING, description: 'Neighborhood/area name, e.g. Gulshan-e-Iqbal, Gulberg.' },
      city: { type: Type.STRING, description: 'City: Karachi or Lahore.' },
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
        description: 'Short, polite Urdu follow-up asking ONE missing required field, or reading back the full job with numbers and asking "Theek hai? Post kar doon?".',
      },
      replyEn: {
        type: Type.STRING,
        description: 'Concise English equivalent of replyUr.',
      },
    },
    required: ['replyUr', 'replyEn'],
  },
};

function sanitizeJobDraft(prev: JobDraft, extracted: Record<string, unknown>, defaultCity: 'Karachi' | 'Lahore', rawTranscript: string): JobDraft {
  const next: JobDraft = {
    ...prev,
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

  if (typeof extracted.headcount === 'number' && Number.isFinite(extracted.headcount)) {
    next.headcount = Math.max(1, Math.min(50, Math.round(extracted.headcount)));
  }

  if (typeof extracted.city === 'string' && extracted.city.trim()) {
    next.city = normalizeCity(extracted.city);
  }

  if (typeof extracted.area === 'string' && extracted.area.trim()) {
    const loc = normalizeArea(extracted.area, next.city || defaultCity);
    next.area = loc.area;
    next.city = loc.city;
  } else if (!next.city) {
    next.city = defaultCity;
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
  if (!draft.skill) missing.push('skill');
  if (!draft.headcount) missing.push('headcount');
  if (!draft.area) missing.push('area');
  if (!draft.date) missing.push('date');
  if (!draft.offeredWage) missing.push('offeredWage');
  return missing;
}

export async function runJobIntakeAgent(input: JobIntakeInput): Promise<JobIntakeOutput> {
  const ai = getGeminiClient();
  const todayIso = new Date().toISOString().slice(0, 10);
  const skillReference = SKILL_TAXONOMY.map((s) => `${s.id} (${s.synonyms.slice(0, 4).join(', ')})`).join('; ');

  const systemInstruction = `You are the Job Intake Agent for "E Mazdoor Center" in Pakistan.
Today's date is ${todayIso}.
Contractor's default city: ${input.contractorCity}.
Current job draft JSON: ${JSON.stringify(input.currentDraft)}.
Allowed skills: ${skillReference}.

Rules:
1. Extract all fields mentioned by the contractor into updateJobDraft (e.g., "Kal Gulshan-e-Iqbal mein 2 rajmistri chahiye, 3500 rupay din ka" -> skill=mason, headcount=2, area=Gulshan-e-Iqbal, city=Karachi, datePhrase=kal, offeredWage=3500).
2. Required fields: skill, headcount, area, date, offeredWage. (Default startTime="08:00", durationDays=1 if not mentioned).
3. If any required field is missing, ask ONLY ONE short follow-up question in Urdu at a time.
4. Once all 5 required fields are filled, read back ALL details including numbers (headcount, date, wage, area) in Urdu and ask "Theek hai? Kaam post kar doon?".
5. Set userConfirmed=true ONLY when all required fields are already filled and contractor confirms ("haan", "theek hai", "post karo", "yes").
6. Always understand Urdu numbers ("saarhe teen hazaar" = 3500, "do hazaar" = 2000).`;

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

  const updatedDraft = sanitizeJobDraft(input.currentDraft, args, input.contractorCity, input.transcript);
  const missingFields = getMissingJobFields(updatedDraft);
  const readyForConfirmation = missingFields.length === 0;
  const confirmed = readyForConfirmation && Boolean(args.userConfirmed);
  updatedDraft.confirmed = confirmed;

  const fallbackUr = readyForConfirmation
    ? `کام کی تفصیل: ${updatedDraft.headcount} ${updatedDraft.skill}، علاقہ ${updatedDraft.area} (${updatedDraft.city})، تاریخ ${updatedDraft.date}، وقت ${updatedDraft.startTime}، دیہاڑی ${updatedDraft.offeredWage} روپے روزانہ۔ کیا یہ ٹھیک ہے؟`
    : 'براہ کرم کام کی مزید تفصیل بتائیں۔';

  const fallbackEn = readyForConfirmation
    ? `Job summary: ${updatedDraft.headcount} ${updatedDraft.skill}(s) in ${updatedDraft.area} (${updatedDraft.city}) on ${updatedDraft.date} at ${updatedDraft.startTime}, Rs ${updatedDraft.offeredWage}/day. Confirm to post?`
    : 'Please share the remaining job detail.';

  const replyUr = typeof args.replyUr === 'string' && args.replyUr.trim() ? args.replyUr.trim() : fallbackUr;
  const replyEn = typeof args.replyEn === 'string' && args.replyEn.trim() ? args.replyEn.trim() : fallbackEn;

  addAgentLog({
    agentName: 'JobIntakeAgent',
    action: confirmed ? 'confirm_job_post' : 'extract_job_post',
    inputSummary: `Contractor said: "${input.transcript.slice(0, 120)}"`,
    outputSummary: confirmed
      ? `Confirmed job: ${updatedDraft.headcount}x ${updatedDraft.skill} @ Rs ${updatedDraft.offeredWage} in ${updatedDraft.area} on ${updatedDraft.date}`
      : `Extracted skill=${updatedDraft.skill || '?'}, missing=[${missingFields.join(',')}]`,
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
