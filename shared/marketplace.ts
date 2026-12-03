import {
  estimateCityDistanceKm,
  getCityWageMultiplier,
  getLocalizedCityName,
  getProvinceLabel,
  normalizeCityValue,
} from './cities.ts';
import { fuzzyCustomSkillSimilarity, getSkillMeta, type SkillId } from './taxonomy.ts';
import type {
  AppLanguage,
  CustomSkillEntry,
  DurationUnit,
  JobDoc,
  JobUrgency,
  WageType,
  WorkerProfileDoc,
} from './types.ts';

/**
 * Market daily-wage benchmarks in Pakistan (PKR/day) by skill.
 * Used by Listing Assistant Agent & live Market Hint.
 */
const BASE_DAILY_MARKET_RATES: Record<SkillId, { min: number; max: number }> = {
  mason: { min: 2800, max: 3600 },
  painter: { min: 2500, max: 3300 },
  electrician: { min: 3000, max: 4200 },
  helper: { min: 1600, max: 2200 },
  plumber: { min: 2800, max: 3800 },
  carpenter: { min: 3000, max: 4000 },
  welder: { min: 2900, max: 3900 },
  tile_fixer: { min: 3200, max: 4200 },
};

export function stripHtml(input: string): string {
  return (input || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/javascript:/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const PHONE_REGEX = /(?:\+92|0092|92|0)?[\s\-./]*3\d{2}[\s\-./]*\d{3}[\s\-./]*\d{4}\b|\b\d{10,13}\b/g;
const ADDRESS_SAFE_PHONE_REGEX = /(?:\+92|0092)[\s\-./]*3\d{2}[\s\-./]*\d{3}[\s\-./]*\d{4}\b|\b03\d{2}[\s\-./]*\d{7}\b|\b\d{10,13}\b/g;
const URL_REGEX = /(?:https?:\/\/|www\.)[^\s]+|wa\.me\/[^\s]+|t\.me\/[^\s]+/gi;
const HANDLE_REGEX = /\b(?:whatsapp|watsapp|jazzcash|easypaisa|sadapay|nayapay|iban|account\s*no)\s*[:#\-]?\s*[a-zA-Z0-9+.\-]{4,}/gi;

const SCAM_KEYWORDS = [
  'registration fee',
  'advance fee',
  'advance payment',
  'pehle paisay',
  'pehle fee',
  'deposit bhejein',
  'jazzcash bhejein',
  'easypaisa bhejein',
  'security deposit',
  'visa fee',
  'dubai visa',
  'cnic photo bhejo',
  'ایڈوانس فیس',
  'رجسٹریشن فیس',
];

const ABUSIVE_KEYWORDS = [
  'harami',
  'kamina',
  'kutta',
  'bc ',
  'mc ',
  'gali',
  'bharwa',
  'idiot',
  'stupid',
  'bitch',
  'bastard',
  'بدتمیز',
  'بدمعاش',
  'حرامی',
];

export interface SanitizeResult {
  cleaned: string;
  masked: boolean;
  hasScamSignal: boolean;
  hasAbusiveSignal: boolean;
}

export function sanitizeAndMaskText(
  raw: string,
  maskContacts: boolean,
  options?: { preserveAddressNumbers?: boolean }
): SanitizeResult {
  let cleaned = stripHtml(raw);
  let masked = false;

  const lower = cleaned.toLowerCase();
  const hasScamSignal = SCAM_KEYWORDS.some((kw) => lower.includes(kw));
  const hasAbusiveSignal = ABUSIVE_KEYWORDS.some((kw) => lower.includes(kw));

  if (maskContacts) {
    const phonePattern = options?.preserveAddressNumbers ? ADDRESS_SAFE_PHONE_REGEX : PHONE_REGEX;
    const afterPhone = cleaned.replace(phonePattern, '[رابطہ چھپایا گیا]');
    const afterUrl = afterPhone.replace(URL_REGEX, '[لنک چھپایا گیا]');
    const afterHandle = afterUrl.replace(HANDLE_REGEX, '[رابطہ چھپایا گیا]');
    if (afterHandle !== cleaned) {
      masked = true;
      cleaned = afterHandle;
    }
  }

  return { cleaned, masked, hasScamSignal, hasAbusiveSignal };
}

/**
 * Sanitizes an address field without masking house/street/plot numbers (only masks 10+ digit phone numbers or URLs).
 */
export function sanitizeAddressText(raw: string): string {
  const cleanedLines = (raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(ADDRESS_SAFE_PHONE_REGEX, '')
    .replace(URL_REGEX, '')
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/\s+/g, ' ')
        .replace(/^[\s,،]+|[\s,،]+$/g, '')
        .trim()
    )
    .filter(Boolean);
  return cleanedLines
    .join(', ')
    .replace(/\s*,\s*,+\s*/g, ', ')
    .slice(0, 250)
    .trim();
}

export function extractLocalityHintFromAddress(address?: string | null): string {
  const clean = (address || '').trim();
  if (!clean) return '';
  const parts = clean
    .split(/[,،\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  // Prefer the chunk containing locality/block/sector/road/chowk/town/colony, or the last descriptive segment
  const localityPart =
    parts.find((p) =>
      /(?:town|colony|sector|phase|block|scheme|chaurangi|chowk|road|bazar|bazaar|abad|garden|society|housing|gulshan|johar|dha|model|cantt|saddar|ٹاون|ٹاؤن|کالونی|بلاک|سیکٹر|چوک|روڈ|بازار|سوسائٹی|گلشن)/i.test(
        p
      )
    ) || parts[parts.length - 1];
  return localityPart.slice(0, 60);
}

export function computeDurationDays(value: number, unit: DurationUnit): number {
  const safeVal = Math.max(1, Math.round(value || 1));
  if (unit === 'one_day') return 1;
  if (unit === 'week') return Math.min(90, safeVal * 7);
  if (unit === 'month') return Math.min(90, safeVal * 30);
  return Math.min(90, safeVal);
}

export function isWithin48Hours(startDate: string, startTime = '08:00'): boolean {
  if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return false;
  const timePart = /^\d{2}:\d{2}$/.test(startTime) ? startTime : '08:00';
  const startMs = new Date(`${startDate}T${timePart}:00`).getTime();
  if (Number.isNaN(startMs)) return false;
  const diffHours = (startMs - Date.now()) / 3600_000;
  return diffHours >= -12 && diffHours <= 48;
}

export function computeListingExpiryIso(urgency: JobUrgency, startDate: string, startTime = '08:00'): string {
  const now = Date.now();
  if (urgency === 'urgent' && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const timePart = /^\d{2}:\d{2}$/.test(startTime) ? startTime : '08:00';
    const dt = new Date(`${startDate}T${timePart}:00`);
    if (!Number.isNaN(dt.getTime())) {
      const minLiveUntil = now + 24 * 3600_000;
      const shiftGraceUntil = dt.getTime() + 6 * 3600_000;
      return new Date(Math.max(minLiveUntil, shiftGraceUntil)).toISOString();
    }
    return new Date(now + 48 * 3600_000).toISOString();
  }
  return new Date(now + 14 * 24 * 3600_000).toISOString();
}

export function isListingExpired(job: JobDoc): boolean {
  if (job.status === 'expired') return true;
  if (!job.expiresAt) return false;
  const ms = new Date(job.expiresAt).getTime();
  return !Number.isNaN(ms) && ms < Date.now();
}

export function computeMarketWageRange(
  skill: SkillId,
  city: string,
  wageType: WageType = 'daily',
  durationDays = 1,
  customSkillLabel?: string
): { min: number; max: number; hintUr: string; hintEn: string } {
  const base = BASE_DAILY_MARKET_RATES[skill] || BASE_DAILY_MARKET_RATES.helper;
  const normCity = normalizeCityValue(city);
  const cityFactor = getCityWageMultiplier(normCity.city, normCity.province);
  const dailyMin = Math.round((base.min * cityFactor) / 100) * 100;
  const dailyMax = Math.round((base.max * cityFactor) / 100) * 100;

  let min = dailyMin;
  let max = dailyMax;
  let unitUr = 'روزانہ';
  let unitEn = 'day';

  if (wageType === 'hourly') {
    min = Math.round(dailyMin / 8 / 50) * 50;
    max = Math.round(dailyMax / 7 / 50) * 50;
    unitUr = 'فی گھنٹہ';
    unitEn = 'hour';
  } else if (wageType === 'fixed') {
    const days = Math.max(1, Math.min(30, durationDays || 1));
    min = Math.round((dailyMin * days * 0.95) / 500) * 500;
    max = Math.round((dailyMax * days * 1.05) / 500) * 500;
    unitUr = 'کل ٹھیکہ';
    unitEn = 'fixed total';
  }

  const skillMeta = getSkillMeta(skill);
  const skillUr = customSkillLabel || skillMeta.ur;
  const skillEn = customSkillLabel || skillMeta.en;
  const cityUr = getLocalizedCityName(normCity.city, 'ur', normCity.province);
  const cityEn = getLocalizedCityName(normCity.city, 'en', normCity.province);
  const minFmt = min.toLocaleString('en-US');
  const maxFmt = max.toLocaleString('en-US');

  return {
    min,
    max,
    hintUr: `${cityUr} میں ${skillUr} کا عام ریٹ: ${minFmt} – ${maxFmt} روپے (${unitUr})`,
    hintEn: `Typical ${skillEn} rate in ${cityEn}: PKR ${minFmt} – ${maxFmt} / ${unitEn}`,
  };
}

export function formatWageRange(job: Pick<JobDoc, 'wageMin' | 'wageMax' | 'offeredWage' | 'wageType'>, language: AppLanguage): string {
  const min = job.wageMin || job.offeredWage || 0;
  const max = job.wageMax || job.offeredWage || min;
  const type: WageType = job.wageType || 'daily';

  const unitUr = type === 'hourly' ? 'فی گھنٹہ' : type === 'fixed' ? 'کل' : 'روزانہ';
  const unitEn = type === 'hourly' ? '/ hr' : type === 'fixed' ? 'fixed' : '/ day';

  const minStr = Math.round(min).toLocaleString('en-US');
  const maxStr = Math.round(max).toLocaleString('en-US');

  if (min === max || !job.wageMax) {
    return language === 'ur' ? `${minStr} روپے ${unitUr}` : `PKR ${minStr} ${unitEn}`;
  }
  return language === 'ur' ? `${minStr} – ${maxStr} روپے ${unitUr}` : `PKR ${minStr} – ${maxStr} ${unitEn}`;
}

export function formatDurationLabel(job: Pick<JobDoc, 'durationValue' | 'durationUnit' | 'durationDays'>, language: AppLanguage): string {
  const unit = job.durationUnit || (job.durationDays === 1 ? 'one_day' : 'day');
  const val = job.durationValue || job.durationDays || 1;
  if (unit === 'one_day') {
    return language === 'ur' ? 'صرف 1 دن' : '1 day only';
  }
  if (unit === 'week') {
    return language === 'ur' ? `${val} ہفتہ` : `${val} wk${val > 1 ? 's' : ''}`;
  }
  if (unit === 'month') {
    return language === 'ur' ? `${val} مہینہ` : `${val} mo${val > 1 ? 's' : ''}`;
  }
  return language === 'ur' ? `${val} دن` : `${val} day${val > 1 ? 's' : ''}`;
}

export function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object') {
    const obj = ts as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function formatRelativeTime(ts: unknown, language: AppLanguage): string {
  const ms = toMillis(ts);
  if (!ms) return language === 'ur' ? 'ابھی' : 'Just now';
  const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (diffMin < 2) return language === 'ur' ? 'ابھی' : 'Just now';
  if (diffMin < 60) return language === 'ur' ? `${diffMin} منٹ پہلے` : `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return language === 'ur' ? `${diffHr} گھنٹے پہلے` : `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  return language === 'ur' ? `${diffDay} دن پہلے` : `${diffDay}d ago`;
}

export interface ListingFitScore {
  score: number;
  distanceKm: number;
  reasonUr: string;
  reasonEn: string;
}

function workerMatchesCustomSkill(
  workerSkills: SkillId[],
  workerCustom: CustomSkillEntry[] | undefined,
  jobCustom: CustomSkillEntry[] | undefined,
  jobOtherSkill?: string
): { matched: boolean; fuzzy: boolean; matchedLabel?: string } {
  const allJobCustom: CustomSkillEntry[] = [
    ...(jobCustom || []),
    ...(jobOtherSkill && !(jobCustom || []).some((c) => c.text === jobOtherSkill)
      ? [{ id: 'other', text: jobOtherSkill, normalizedKey: jobOtherSkill.toLowerCase(), isCustom: true as const }]
      : []),
  ];
  for (const jcs of allJobCustom) {
    if (jcs.mappedSkillId && workerSkills.includes(jcs.mappedSkillId)) {
      return { matched: true, fuzzy: false, matchedLabel: jcs.text };
    }
    for (const wcs of workerCustom || []) {
      if (wcs.normalizedKey === jcs.normalizedKey || wcs.text.toLowerCase() === jcs.text.toLowerCase()) {
        return { matched: true, fuzzy: false, matchedLabel: wcs.text };
      }
      if (wcs.mappedSkillId && jcs.mappedSkillId && wcs.mappedSkillId === jcs.mappedSkillId) {
        return { matched: true, fuzzy: false, matchedLabel: wcs.text };
      }
      if (fuzzyCustomSkillSimilarity(wcs.text, jcs.text) >= 0.6) {
        return { matched: false, fuzzy: true, matchedLabel: wcs.text };
      }
    }
  }
  return { matched: false, fuzzy: false };
}

/**
 * Deterministic Matching Agent scoring of a marketplace listing for a specific worker.
 */
export function scoreListingForWorker(job: JobDoc, worker?: WorkerProfileDoc | null): ListingFitScore {
  if (!worker) {
    return {
      score: job.urgency === 'urgent' ? 85 : 72,
      distanceKm: 5,
      reasonUr: 'تازہ کھلا کام',
      reasonEn: 'Fresh open listing',
    };
  }

  const jobSkills = job.skills && job.skills.length > 0 ? job.skills : [job.skill];
  const matchedSkill = jobSkills.find((s) => worker.skills.includes(s));
  const workerMappedFromCustom = (worker.customSkills || []).find(
    (cs) => cs.mappedSkillId && jobSkills.includes(cs.mappedSkillId)
  );
  const customMatch = workerMatchesCustomSkill(
    worker.skills,
    worker.customSkills,
    job.customSkills,
    job.otherSkill
  );

  let skillPts = 8;
  if (matchedSkill || customMatch.matched) {
    skillPts = 40;
  } else if (workerMappedFromCustom || customMatch.fuzzy) {
    skillPts = 32;
  }

  const normWorker = normalizeCityValue(worker.city, worker.province);
  const normJob = normalizeCityValue(job.city, job.province);
  const sameCity = normWorker.cityId === normJob.cityId;
  const sameProvince = normWorker.province === normJob.province;

  const willingScope = worker.willingToWorkIn?.scope || 'home_only';
  const willingCities = (worker.willingToWorkIn?.cities || []).map((c) => normalizeCityValue(c, worker.province).cityId);
  const willingToTravelHere =
    willingScope === 'pakistan' ||
    (willingScope === 'province' && sameProvince) ||
    willingCities.includes(normJob.cityId);

  const distanceKm = estimateCityDistanceKm({
    cityA: worker.city,
    provinceA: normWorker.province,
    coordsA: worker.coords,
    localityA: worker.localityHint,
    cityB: job.city,
    provinceB: normJob.province,
    localityB: job.localityHint,
  });

  const explicitCityMatch = willingCities.includes(normJob.cityId);

  let proxPts = 4;
  if (sameCity) {
    proxPts = distanceKm <= 4 ? 30 : 25;
  } else if (explicitCityMatch) {
    proxPts = 22;
  } else if (sameProvince && (willingScope === 'province' || willingScope === 'pakistan')) {
    proxPts = 20;
  } else if (willingScope === 'pakistan') {
    proxPts = 16;
  } else if (sameProvince) {
    proxPts = 14;
  }

  const wageUpper = job.wageMax || job.offeredWage || 0;
  let wagePts = 12;
  if (job.wageType === 'hourly') {
    wagePts = wageUpper * 8 >= worker.wageMin ? 20 : 12;
  } else if (job.wageType === 'fixed') {
    const dailyEq = wageUpper / Math.max(1, job.durationDays || 1);
    wagePts = dailyEq >= worker.wageMin ? 20 : 12;
  } else {
    if (wageUpper >= worker.wageMin) wagePts = 20;
    else if (wageUpper >= worker.wageMin * 0.85) wagePts = 14;
    else wagePts = 6;
  }

  const urgencyBonus = job.urgency === 'urgent' ? 6 : 0;
  const verifiedBonus = job.contractorVerified ? 4 : 0;

  const score = Math.min(100, Math.max(15, Math.round(skillPts + proxPts + wagePts + urgencyBonus + verifiedBonus)));

  const reasonsUr: string[] = [];
  const reasonsEn: string[] = [];

  if (matchedSkill) {
    const sm = getSkillMeta(matchedSkill);
    reasonsUr.push(`آپ کی مہارت (${sm.ur}) سے میل کھاتا ہے`);
    reasonsEn.push(`Matches your ${sm.en} skill`);
  } else if (customMatch.matchedLabel || workerMappedFromCustom?.text) {
    const label = customMatch.matchedLabel || workerMappedFromCustom?.text || '';
    reasonsUr.push(`ہنر (${label}) سے مطابقت رکھتا ہے`);
    reasonsEn.push(`Matches skill (${label})`);
  }

  const jobCityUr = getLocalizedCityName(job.city, 'ur', normJob.province);
  const jobCityEn = getLocalizedCityName(job.city, 'en', normJob.province);
  if (sameCity) {
    reasonsUr.push(`آپ کے شہر ${jobCityUr} میں`);
    reasonsEn.push(`In your city (${jobCityEn})`);
  } else if (willingToTravelHere) {
    reasonsUr.push(`آپ کے منتخب کردہ شہر ${jobCityUr} میں`);
    reasonsEn.push(`Matches your travel city (${jobCityEn})`);
  } else if (sameProvince) {
    const provUr = getProvinceLabel(normJob.province, 'ur');
    const provEn = getProvinceLabel(normJob.province, 'en');
    reasonsUr.push(`قریبی شہر ${jobCityUr} (${provUr})`);
    reasonsEn.push(`Same province (${provEn}) · ${jobCityEn}`);
  }

  if (wagePts >= 18) {
    reasonsUr.push('اجرت آپ کے معیار کے مطابق ہے');
    reasonsEn.push('Pay fits your expected wage');
  }

  return {
    score,
    distanceKm,
    reasonUr: reasonsUr.slice(0, 2).join(' · ') || 'آپ کے لیے موزوں کام',
    reasonEn: reasonsEn.slice(0, 2).join(' · ') || 'Good fit for your profile',
  };
}
