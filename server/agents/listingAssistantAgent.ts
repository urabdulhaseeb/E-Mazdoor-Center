import { Type } from '@google/genai';
import { getGeminiClient, TEXT_MODEL, withRetry } from '../geminiClient.ts';
import {
  getLocalizedCityName,
  heuristicMapCustomSkill,
  normalizeCityValue,
  normalizeSkill,
  resolveCityFromTextOrSpeech,
  sanitizeCustomSkillInput,
  SKILLS,
  type ProvinceId,
  type SkillId,
} from '../../shared/taxonomy.ts';
import type { CustomCityInfo, CustomSkillEntry, DurationUnit, JobExtras, JobUrgency, WageType } from '../../shared/types.ts';
import {
  computeDurationDays,
  computeMarketWageRange,
  extractLocalityHintFromAddress,
  isWithin48Hours,
  sanitizeAddressText,
  sanitizeAndMaskText,
  stripHtml,
} from '../../shared/marketplace.ts';
import { addAgentLog } from '../store.ts';

export interface ListingDraftPayload {
  title?: string;
  skills?: SkillId[];
  customSkills?: CustomSkillEntry[];
  otherSkill?: string;
  headcount?: number;
  durationValue?: number;
  durationUnit?: DurationUnit;
  startDate?: string;
  startTime?: string;
  city?: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  address?: string;
  localityHint?: string;
  landmark?: string;
  wageType?: WageType;
  wageMin?: number;
  wageMax?: number;
  extras?: JobExtras;
  urgency?: JobUrgency;
  description?: string;
}

export interface ListingVoiceFillInput {
  transcript: string;
  currentDraft: ListingDraftPayload;
  contractorCity: string;
  contractorProvince?: ProvinceId;
  language: 'ur' | 'en';
  actorUid: string;
}

export interface ListingVoiceFillOutput {
  draft: ListingDraftPayload;
  missingFields: string[];
  readyForPreview: boolean;
  replyUr: string;
  replyEn: string;
}

export interface ListingDraftCheckInput {
  draft: ListingDraftPayload;
  language: 'ur' | 'en';
  actorUid: string;
}

export interface ListingDraftCheckOutput {
  valid: boolean;
  errorsUr: string[];
  errorsEn: string[];
  warningsUr: string[];
  warningsEn: string[];
  marketMin: number;
  marketMax: number;
  hintUr: string;
  hintEn: string;
  suggestedFix?: {
    wageMin?: number;
    wageMax?: number;
    urgency?: JobUrgency;
  };
}

function isoDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function fallbackExtractListing(
  transcript: string,
  current: ListingDraftPayload,
  contractorCity: string,
  contractorProvince?: ProvinceId
): ListingDraftPayload {
  const lower = transcript.toLowerCase();
  const next: ListingDraftPayload = { ...current };

  const detectedSkills = new Set<SkillId>(next.skills || []);
  for (const s of SKILLS) {
    if (
      lower.includes(s.id) ||
      lower.includes(s.labelEn.toLowerCase()) ||
      s.synonyms.some((syn) => lower.includes(syn.toLowerCase()))
    ) {
      detectedSkills.add(s.id);
    }
  }
  const primarySkill = normalizeSkill(transcript);
  if (primarySkill) detectedSkills.add(primarySkill);
  if (detectedSkills.size > 0) next.skills = Array.from(detectedSkills);

  const cityMatch = resolveCityFromTextOrSpeech(transcript);
  if (cityMatch.city) {
    next.city = cityMatch.city.en;
    next.cityId = cityMatch.city.id;
    next.province = cityMatch.city.province;
    next.customCity = null;
  } else if (!next.city) {
    const norm = normalizeCityValue(contractorCity, contractorProvince);
    next.city = norm.city;
    next.cityId = norm.cityId;
    next.province = norm.province;
    next.customCity = norm.customCity || null;
  }

  if (lower.includes('aaj') || lower.includes('today') || lower.includes('آج')) next.startDate = isoDateOffset(0);
  else if (lower.includes('kal') || lower.includes('tomorrow') || lower.includes('کل')) next.startDate = isoDateOffset(1);
  else if (lower.includes('parson') || lower.includes('پرسوں')) next.startDate = isoDateOffset(2);

  if (lower.includes('urgent') || lower.includes('fori') || lower.includes('فوری') || lower.includes('aaj')) {
    next.urgency = 'urgent';
  } else if (!next.urgency) {
    next.urgency = 'standard';
  }

  const countMatch = lower.match(/\b(\d{1,2})\s*(mazdoor|worker|mistri|painter|electrician|plumber|helper|banday|log|مزدور|مستری)/);
  if (countMatch) {
    const n = Number(countMatch[1]);
    if (n >= 1 && n <= 50) next.headcount = n;
  }

  const nums = (transcript.match(/\b\d{3,6}\b/g) || []).map(Number).filter((n) => n >= 200 && n <= 500000);
  if (nums.length >= 2) {
    const sorted = nums.slice(0, 2).sort((a, b) => a - b);
    next.wageMin = sorted[0];
    next.wageMax = sorted[1];
  } else if (nums.length === 1) {
    next.wageMin = nums[0];
    next.wageMax = Math.round(nums[0] * 1.15);
  }

  if (lower.includes('hour') || lower.includes('ghanta') || lower.includes('گھنٹ')) next.wageType = 'hourly';
  else if (lower.includes('fixed') || lower.includes('theka') || lower.includes('ٹھیکہ')) next.wageType = 'fixed';
  else if (!next.wageType) next.wageType = 'daily';

  const extras: JobExtras = {
    meals: Boolean(next.extras?.meals || lower.includes('khana') || lower.includes('meal') || lower.includes('کھانا')),
    transport: Boolean(next.extras?.transport || lower.includes('transport') || lower.includes('kiraya') || lower.includes('سواری')),
    tools: Boolean(next.extras?.tools || lower.includes('tool') || lower.includes('auzar') || lower.includes('اوزار')),
    accommodation: Boolean(next.extras?.accommodation || lower.includes('rehaish') || lower.includes('stay') || lower.includes('رہائش')),
  };
  next.extras = extras;

  if (!next.description || next.description.length < 10) {
    next.description = stripHtml(transcript).slice(0, 1000);
  }
  if (!next.title && next.skills?.length) {
    const firstMeta = SKILLS.find((s) => s.id === next.skills![0]);
    next.title = `${next.headcount || 1} ${firstMeta?.labelEn || 'Worker'} needed in ${next.city || contractorCity}`;
  }
  return next;
}

export async function runListingVoiceFill(input: ListingVoiceFillInput): Promise<ListingVoiceFillOutput> {
  const cleanTranscript = stripHtml(input.transcript).slice(0, 800);
  const today = isoDateOffset(0);
  const tomorrow = isoDateOffset(1);
  const dayAfter = isoDateOffset(2);

  let merged = fallbackExtractListing(cleanTranscript, input.currentDraft, input.contractorCity, input.contractorProvince);

  try {
    const ai = getGeminiClient();
    const prompt = `You are the Listing Assistant for E Mazdoor Center across all of Pakistan.
Extract structured job listing fields from the contractor's Urdu, Roman Urdu, or English voice description.
Today=${today}, Kal/Tomorrow=${tomorrow}, Parson=${dayAfter}. Default city=${input.contractorCity}.
Allowed core skills: mason, painter, electrician, helper, plumber, carpenter, welder, tile_fixer.
If another trade is mentioned (e.g. solar fitter, gypsum ceiling), put it in otherSkill (<=40 chars).
Cities supported: ANY city across Pakistan (e.g., Karachi, Lahore, Islamabad, Rawalpindi, Faisalabad, Multan, Peshawar, Quetta, Hyderabad, Sialkot, Muzaffarabad, Gilgit, etc.).
Put any street, block, chowk, or landmark address into "address" (do NOT invent details).
Allowed durationUnit: one_day, day, week, month.
Allowed wageType: daily, hourly, fixed.
Allowed urgency: standard, urgent (only urgent if needed within 48h).

Current draft: ${JSON.stringify(input.currentDraft)}
Contractor said: "${cleanTranscript}"

Return updated fields ONLY when clearly stated or already in draft. Keep title short (<= 80 chars) and friendly. Put any extra detail in description (<= 600 chars). Do NOT invent phone numbers or contact links.`;

    const response = await withRetry(() =>
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              skills: { type: Type.ARRAY, items: { type: Type.STRING } },
              otherSkill: { type: Type.STRING },
              headcount: { type: Type.NUMBER },
              durationValue: { type: Type.NUMBER },
              durationUnit: { type: Type.STRING },
              startDate: { type: Type.STRING },
              startTime: { type: Type.STRING },
              city: { type: Type.STRING },
              province: { type: Type.STRING },
              address: { type: Type.STRING },
              landmark: { type: Type.STRING },
              wageType: { type: Type.STRING },
              wageMin: { type: Type.NUMBER },
              wageMax: { type: Type.NUMBER },
              meals: { type: Type.BOOLEAN },
              transport: { type: Type.BOOLEAN },
              tools: { type: Type.BOOLEAN },
              accommodation: { type: Type.BOOLEAN },
              urgency: { type: Type.STRING },
              description: { type: Type.STRING },
              replyUr: { type: Type.STRING },
              replyEn: { type: Type.STRING },
            },
            required: ['replyUr', 'replyEn'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
    if (typeof parsed.title === 'string' && parsed.title.trim()) {
      merged.title = sanitizeAndMaskText(parsed.title, true, { preserveAddressNumbers: true }).cleaned.slice(0, 120);
    }
    if (Array.isArray(parsed.skills) && parsed.skills.length > 0) {
      const validSkills = parsed.skills
        .map((s) => normalizeSkill(String(s)))
        .filter((s): s is SkillId => Boolean(s));
      if (validSkills.length > 0) merged.skills = Array.from(new Set(validSkills));
    }
    if (typeof parsed.otherSkill === 'string' && parsed.otherSkill.trim()) {
      const check = sanitizeCustomSkillInput(parsed.otherSkill, merged.skills || [], merged.customSkills || []);
      if (check.ok) {
        merged.otherSkill = check.text;
        const entry: CustomSkillEntry = {
          id: check.id,
          text: check.text,
          normalizedKey: check.normalizedKey,
          mappedSkillId: heuristicMapCustomSkill(check.text),
          isCustom: true,
        };
        merged.customSkills = [...(merged.customSkills || []), entry].slice(0, 2);
      }
    }
    if (typeof parsed.headcount === 'number' && parsed.headcount >= 1 && parsed.headcount <= 50) {
      merged.headcount = Math.round(parsed.headcount);
    }
    if (typeof parsed.durationValue === 'number' && parsed.durationValue >= 1 && parsed.durationValue <= 90) {
      merged.durationValue = Math.round(parsed.durationValue);
    }
    if (typeof parsed.durationUnit === 'string' && ['one_day', 'day', 'week', 'month'].includes(parsed.durationUnit)) {
      merged.durationUnit = parsed.durationUnit as DurationUnit;
    }
    if (typeof parsed.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.startDate)) {
      merged.startDate = parsed.startDate;
    }
    if (typeof parsed.startTime === 'string' && parsed.startTime.trim()) {
      merged.startTime = parsed.startTime.trim().slice(0, 10);
    }
    if (typeof parsed.city === 'string' && parsed.city.trim()) {
      const resolved = resolveCityFromTextOrSpeech(parsed.city);
      if (resolved.city) {
        merged.city = resolved.city.en;
        merged.cityId = resolved.city.id;
        merged.province = resolved.city.province;
        merged.customCity = null;
      } else {
        const norm = normalizeCityValue(
          parsed.city,
          typeof parsed.province === 'string' ? parsed.province : input.contractorProvince
        );
        merged.city = norm.city;
        merged.cityId = norm.cityId;
        merged.province = norm.province;
        merged.customCity = norm.customCity || null;
      }
    }
    if (typeof parsed.address === 'string' && parsed.address.trim()) {
      const cleanAddr = sanitizeAddressText(parsed.address);
      if (cleanAddr) {
        merged.address = cleanAddr;
        merged.localityHint = extractLocalityHintFromAddress(cleanAddr);
      }
    }
    if (typeof parsed.landmark === 'string' && parsed.landmark.trim()) {
      merged.landmark = stripHtml(parsed.landmark).slice(0, 120);
      if (!merged.address) {
        merged.address = merged.landmark;
        merged.localityHint = extractLocalityHintFromAddress(merged.landmark);
      }
    }
    if (typeof parsed.wageType === 'string' && ['daily', 'hourly', 'fixed'].includes(parsed.wageType)) {
      merged.wageType = parsed.wageType as WageType;
    }
    if (typeof parsed.wageMin === 'number' && parsed.wageMin > 0 && parsed.wageMin <= 500000) {
      merged.wageMin = Math.round(parsed.wageMin);
    }
    if (typeof parsed.wageMax === 'number' && parsed.wageMax > 0 && parsed.wageMax <= 500000) {
      merged.wageMax = Math.round(parsed.wageMax);
    }
    if (merged.wageMin && (!merged.wageMax || merged.wageMax < merged.wageMin)) {
      merged.wageMax = merged.wageMin;
    }
    merged.extras = {
      meals: typeof parsed.meals === 'boolean' ? parsed.meals : Boolean(merged.extras?.meals),
      transport: typeof parsed.transport === 'boolean' ? parsed.transport : Boolean(merged.extras?.transport),
      tools: typeof parsed.tools === 'boolean' ? parsed.tools : Boolean(merged.extras?.tools),
      accommodation: typeof parsed.accommodation === 'boolean' ? parsed.accommodation : Boolean(merged.extras?.accommodation),
    };
    if (parsed.urgency === 'urgent' || parsed.urgency === 'standard') {
      merged.urgency = parsed.urgency;
    }
    if (typeof parsed.description === 'string' && parsed.description.trim()) {
      merged.description = sanitizeAndMaskText(parsed.description, true).cleaned.slice(0, 1000);
    }

    const missingFields: string[] = [];
    if ((!merged.skills || merged.skills.length === 0) && (!merged.customSkills || merged.customSkills.length === 0)) {
      missingFields.push('skills');
    }
    if (!merged.city) missingFields.push('city');
    if (!merged.wageMin) missingFields.push('wage');
    if (!merged.startDate) merged.startDate = tomorrow;
    if (!merged.headcount) merged.headcount = 1;
    if (!merged.durationUnit) {
      merged.durationUnit = 'day';
      merged.durationValue = merged.durationValue || 1;
    }
    if (!merged.title && (merged.skills?.length || merged.customSkills?.length)) {
      const meta = merged.skills?.[0] ? SKILLS.find((s) => s.id === merged.skills![0]) : undefined;
      const skillTitle = merged.customSkills?.[0]?.text || meta?.labelEn || 'Worker';
      merged.title = `${merged.headcount} ${skillTitle} — ${merged.city || input.contractorCity}`;
    }

    if (merged.urgency === 'urgent' && merged.startDate && !isWithin48Hours(merged.startDate, merged.startTime)) {
      merged.urgency = 'standard';
    }

    const readyForPreview = missingFields.length === 0;
    const replyUr =
      typeof parsed.replyUr === 'string' && parsed.replyUr.trim()
        ? parsed.replyUr.trim()
        : readyForPreview
          ? 'بہت خوب! تمام تفصیلات بھر دی گئی ہیں، اب پیش نظارہ چیک کر کے شائع کریں۔'
          : 'شکریہ! براہ کرم باقی تفصیلات (کام کی قسم، شہر یا اجرت) بتائیں۔';
    const replyEn =
      typeof parsed.replyEn === 'string' && parsed.replyEn.trim()
        ? parsed.replyEn.trim()
        : readyForPreview
          ? 'Great! All required fields are filled. Review the preview and publish.'
          : `Almost done! Please mention the remaining details: ${missingFields.join(', ')}.`;

    addAgentLog({
      agentName: 'JobIntakeAgent',
      action: 'listing_voice_fill',
      inputSummary: `Voice listing: "${cleanTranscript.slice(0, 100)}"`,
      outputSummary: `Filled ${Object.keys(merged).length} fields; missing=[${missingFields.join(',')}]`,
      relatedId: input.actorUid,
      actorUid: input.actorUid,
    });

    return { draft: merged, missingFields, readyForPreview, replyUr, replyEn };
  } catch (err) {
    console.error('Listing voice fill fallback:', err instanceof Error ? err.message : err);
    const missingFields: string[] = [];
    if (!merged.skills?.length && !merged.customSkills?.length) missingFields.push('skills');
    if (!merged.city) missingFields.push('city');
    if (!merged.wageMin) missingFields.push('wage');
    if (!merged.startDate) merged.startDate = tomorrow;
    if (!merged.headcount) merged.headcount = 1;
    if (!merged.durationUnit) {
      merged.durationUnit = 'day';
      merged.durationValue = merged.durationValue || 1;
    }

    addAgentLog({
      agentName: 'JobIntakeAgent',
      action: 'listing_voice_fill_fallback',
      inputSummary: `Voice listing fallback: "${cleanTranscript.slice(0, 100)}"`,
      outputSummary: `Extracted skills=${merged.skills?.join(',') || 'none'}, city=${merged.city || 'none'}`,
      relatedId: input.actorUid,
      actorUid: input.actorUid,
    });

    return {
      draft: merged,
      missingFields,
      readyForPreview: missingFields.length === 0,
      replyUr:
        missingFields.length === 0
          ? 'تفصیلات بھر دی گئی ہیں۔ اب پیش نظارہ دیکھ کر شائع کریں۔'
          : 'کچھ تفصیلات باقی ہیں (شہر، مہارت یا اجرت)۔ بولیں یا نیچے منتخب کریں۔',
      replyEn:
        missingFields.length === 0
          ? 'Listing fields filled. Check preview and publish.'
          : `Please specify: ${missingFields.join(', ')}.`,
    };
  }
}

export async function runListingDraftCheck(input: ListingDraftCheckInput): Promise<ListingDraftCheckOutput> {
  const d = input.draft;
  const skill: SkillId = d.skills?.[0] || d.customSkills?.[0]?.mappedSkillId || 'helper';
  const customSkillLabel = d.customSkills?.[0]?.text || d.otherSkill;
  const normCity = normalizeCityValue(d.city, d.province);
  const city = normCity.city;
  const cityUr = getLocalizedCityName(city, 'ur', normCity.province);
  const cityEn = getLocalizedCityName(city, 'en', normCity.province);
  const wageType: WageType = d.wageType || 'daily';
  const durationDays = computeDurationDays(d.durationValue || 1, d.durationUnit || 'day');

  const market = computeMarketWageRange(skill, city, wageType, durationDays, customSkillLabel);
  const errorsUr: string[] = [];
  const errorsEn: string[] = [];
  const warningsUr: string[] = [];
  const warningsEn: string[] = [];
  let suggestedFix: ListingDraftCheckOutput['suggestedFix'];

  if (d.headcount !== undefined && (d.headcount < 1 || d.headcount > 50)) {
    errorsUr.push('مزدوروں کی تعداد 1 سے 50 کے درمیان ہونی چاہیے۔');
    errorsEn.push('Workers needed must be between 1 and 50.');
  }
  if (d.wageMin !== undefined && d.wageMin <= 0) {
    errorsUr.push('کم از کم اجرت صفر سے زیادہ ہونی چاہیے۔');
    errorsEn.push('Minimum wage must be greater than 0.');
  }
  if (d.wageMin !== undefined && d.wageMax !== undefined && d.wageMin > d.wageMax) {
    errorsUr.push('کم از کم اجرت زیادہ سے زیادہ اجرت سے کم ہونی چاہیے۔');
    errorsEn.push('Minimum wage must be less than or equal to maximum wage.');
  }
  if (d.description && d.description.length > 1000) {
    errorsUr.push('تفصیل 1000 حروف سے کم ہونی چاہیے۔');
    errorsEn.push('Description must be 1000 characters or less.');
  }
  if (d.address && d.address.length > 250) {
    errorsUr.push('مکمل پتہ 250 حروف سے کم ہونا چاہیے۔');
    errorsEn.push('Full address must be 250 characters or less.');
  }
  if (d.urgency === 'urgent' && d.startDate && !isWithin48Hours(d.startDate, d.startTime)) {
    errorsUr.push('فوری اشتہار کے لیے کام 48 گھنٹوں کے اندر شروع ہونا ضروری ہے۔');
    errorsEn.push('Urgent listings must start within 48 hours.');
    suggestedFix = { ...(suggestedFix || {}), urgency: 'standard' };
  }

  if (d.wageMax && d.wageMax < Math.round(market.min * 0.78)) {
    warningsUr.push(
      `یہ اجرت ${cityUr} کے مارکیٹ ریٹ (PKR ${market.min.toLocaleString()} – ${market.max.toLocaleString()}) سے کافی کم ہے — مزدور کم درخواست دے سکتے ہیں۔`
    );
    warningsEn.push(
      `This pay is well below typical ${cityEn} market rates (PKR ${market.min.toLocaleString()} – ${market.max.toLocaleString()}) — you may get fewer applicants.`
    );
    suggestedFix = { ...(suggestedFix || {}), wageMin: market.min, wageMax: market.max };
  } else if (d.wageMin && d.wageMin > Math.round(market.max * 2.2) && wageType !== 'fixed') {
    warningsUr.push('یہ اجرت عام ریٹ سے بہت زیادہ لگتی ہے — براہ کرم رقم دوبارہ چیک کر لیں۔');
    warningsEn.push('This rate looks unusually high for the selected unit — please double-check.');
  }

  addAgentLog({
    agentName: 'JobIntakeAgent',
    action: 'listing_market_hint',
    inputSummary: `Checked draft (${skill}, ${city}, ${wageType}, PKR ${d.wageMin || 0}-${d.wageMax || 0})`,
    outputSummary: `Market PKR ${market.min}-${market.max}; errors=${errorsEn.length}, warnings=${warningsEn.length}`,
    relatedId: input.actorUid,
    actorUid: input.actorUid,
  });

  return {
    valid: errorsEn.length === 0,
    errorsUr,
    errorsEn,
    warningsUr,
    warningsEn,
    marketMin: market.min,
    marketMax: market.max,
    hintUr: market.hintUr,
    hintEn: market.hintEn,
    suggestedFix,
  };
}
