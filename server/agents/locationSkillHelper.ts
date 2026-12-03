import { Type } from '@google/genai';
import { getGeminiClient, TEXT_MODEL, withRetry } from '../geminiClient.ts';
import {
  heuristicMapCustomSkill,
  normalizeSkill,
  sanitizeCustomSkillInput,
  SKILL_TAXONOMY,
  type SkillId,
  VALID_SKILL_IDS,
} from '../../shared/taxonomy.ts';
import { extractLocalityHintFromAddress, sanitizeAddressText } from '../../shared/marketplace.ts';
import type { AddressParts, CustomSkillEntry } from '../../shared/types.ts';
import { addAgentLog } from '../store.ts';

const customSkillUsageCounts = new Map<string, { text: string; count: number; mappedSkillId?: SkillId }>();

export interface NormalizeSkillRequest {
  text: string;
  existingSkills?: SkillId[];
  existingCustomSkills?: CustomSkillEntry[];
  language?: 'ur' | 'en';
  actorUid: string;
}

export interface NormalizeSkillResponse {
  ok: true;
  entry: CustomSkillEntry;
  confirmationUr: string;
  confirmationEn: string;
}

export async function normalizeAndTrackCustomSkill(
  input: NormalizeSkillRequest
): Promise<NormalizeSkillResponse | { ok: false; error: string; messageUr: string }> {
  const sanitized = sanitizeCustomSkillInput(
    input.text,
    input.existingSkills || [],
    input.existingCustomSkills || []
  );

  if (!sanitized.ok) {
    return { ok: false, error: sanitized.reasonEn, messageUr: sanitized.reasonUr };
  }

  let mappedSkillId: SkillId | undefined = heuristicMapCustomSkill(sanitized.text);
  let appropriate = true;

  try {
    const ai = getGeminiClient();
    const taxonomyList = SKILL_TAXONOMY.map((s) => `${s.id} (${s.labelEn} / ${s.labelUr})`).join('; ');
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: `Evaluate this custom trade/skill entered by a Pakistani daily-wage worker or contractor: "${sanitized.text}".
Core categories: ${taxonomyList}.
1. Set appropriate=false ONLY if it is abusive, nonsensical gibberish, spam, illegal, or unsafe.
2. If it clearly fits one of the 8 core categories above (e.g., "ٹائل فٹر" -> "tile_fixer", "Solar Fitter" -> "electrician", "AC Technician" -> "electrician", "Gypsum Ceiling" -> "painter", "Steel Fixer" -> "welder"), set mappedSkillId to that ID; otherwise leave mappedSkillId empty.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              appropriate: { type: Type.BOOLEAN },
              mappedSkillId: { type: Type.STRING },
            },
            required: ['appropriate'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      appropriate?: boolean;
      mappedSkillId?: string;
    };
    if (parsed.appropriate === false) {
      appropriate = false;
    }
    if (typeof parsed.mappedSkillId === 'string' && parsed.mappedSkillId.trim()) {
      const norm = normalizeSkill(parsed.mappedSkillId);
      if (norm && VALID_SKILL_IDS.includes(norm)) {
        mappedSkillId = norm;
      }
    }
  } catch (err) {
    console.error('Custom skill normalize fallback:', err instanceof Error ? err.message : err);
  }

  if (!appropriate) {
    return {
      ok: false,
      error: 'Please enter a valid trade or work skill name.',
      messageUr: 'براہ کرم کام یا ہنر کا درست نام لکھیں۔',
    };
  }

  const prev = customSkillUsageCounts.get(sanitized.normalizedKey);
  customSkillUsageCounts.set(sanitized.normalizedKey, {
    text: sanitized.text,
    count: (prev?.count || 0) + 1,
    mappedSkillId: mappedSkillId || prev?.mappedSkillId,
  });

  const entry: CustomSkillEntry = {
    id: sanitized.id,
    text: sanitized.text,
    normalizedKey: sanitized.normalizedKey,
    ...(mappedSkillId ? { mappedSkillId } : {}),
    isCustom: true,
  };

  addAgentLog({
    agentName: 'OnboardingAgent',
    action: 'normalize_custom_skill',
    inputSummary: `Custom skill "${sanitized.text}"`,
    outputSummary: `normalizedKey=${sanitized.normalizedKey}, mappedSkillId=${mappedSkillId || 'none'}`,
    relatedId: input.actorUid,
    actorUid: input.actorUid,
  });

  return {
    ok: true,
    entry,
    confirmationUr: `میں نے '${entry.text}' لکھا ہے، ٹھیک ہے؟`,
    confirmationEn: `Added '${entry.text}', looks good?`,
  };
}

export interface TidyAddressRequest {
  text: string;
  city?: string;
  language?: 'ur' | 'en';
  actorUid: string;
}

export interface TidyAddressResponse {
  tidiedAddress: string;
  addressParts: AddressParts;
  localityHint: string;
}

export async function tidySpokenOrTypedAddress(input: TidyAddressRequest): Promise<TidyAddressResponse> {
  const safeBase = sanitizeAddressText(input.text);
  if (!safeBase) {
    return {
      tidiedAddress: '',
      addressParts: {},
      localityHint: '',
    };
  }

  let tidiedAddress = safeBase;
  let localityHint = extractLocalityHintFromAddress(safeBase);
  let addressParts: AddressParts = localityHint ? { locality: localityHint } : {};

  try {
    const ai = getGeminiClient();
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: `Tidy punctuation and structure of this Pakistani street/site address spoken or typed by a user.
City context: ${input.city || 'Pakistan'}.
Raw address: "${safeBase}"

CRITICAL RULES:
- Preserve ALL exact numbers (house number, plot number, street/gali number, sector, block, phase) and names verbatim.
- NEVER invent, guess, or add any street, block, or city that was NOT in the raw address.
- Keep it in the same script/language the user used (Urdu or English/Roman Urdu), max 240 chars.
- Extract optional structured addressParts (house, street, block, locality, landmark) ONLY from facts present in raw address, and a short 2–5 word localityHint (general neighborhood/sector/chowk without house number, for privacy preview).`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tidiedAddress: { type: Type.STRING },
              house: { type: Type.STRING },
              street: { type: Type.STRING },
              block: { type: Type.STRING },
              locality: { type: Type.STRING },
              landmark: { type: Type.STRING },
              localityHint: { type: Type.STRING },
            },
            required: ['tidiedAddress', 'localityHint'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      tidiedAddress?: string;
      house?: string;
      street?: string;
      block?: string;
      locality?: string;
      landmark?: string;
      localityHint?: string;
    };

    if (typeof parsed.tidiedAddress === 'string' && parsed.tidiedAddress.trim()) {
      tidiedAddress = sanitizeAddressText(parsed.tidiedAddress) || safeBase;
    }
    const cleanParts: AddressParts = {};
    if (typeof parsed.house === 'string' && parsed.house.trim()) cleanParts.house = parsed.house.trim().slice(0, 40);
    if (typeof parsed.street === 'string' && parsed.street.trim()) cleanParts.street = parsed.street.trim().slice(0, 50);
    if (typeof parsed.block === 'string' && parsed.block.trim()) cleanParts.block = parsed.block.trim().slice(0, 50);
    if (typeof parsed.locality === 'string' && parsed.locality.trim()) cleanParts.locality = parsed.locality.trim().slice(0, 60);
    if (typeof parsed.landmark === 'string' && parsed.landmark.trim()) cleanParts.landmark = parsed.landmark.trim().slice(0, 80);
    addressParts = cleanParts;

    if (typeof parsed.localityHint === 'string' && parsed.localityHint.trim()) {
      localityHint = parsed.localityHint.trim().slice(0, 60);
    }
  } catch (err) {
    console.error('Address tidy fallback:', err instanceof Error ? err.message : err);
  }

  return {
    tidiedAddress: tidiedAddress.slice(0, 250),
    addressParts,
    localityHint: localityHint.slice(0, 60),
  };
}
