import { estimateDistanceKm as estimateAreaDistanceKm, getSkillMeta, type SkillId } from './taxonomy.ts';
import type {
  AppLanguage,
  DurationUnit,
  JobDoc,
  JobUrgency,
  WageType,
  WorkerProfileDoc,
} from './types.ts';

/**
 * Market daily-wage benchmarks in Pakistan (PKR/day) by skill & city.
 * Used by Listing Assistant Agent & live Market Hint on Step 3.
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

export function sanitizeAndMaskText(raw: string, maskContacts: boolean): SanitizeResult {
  let cleaned = stripHtml(raw);
  let masked = false;

  const lower = cleaned.toLowerCase();
  const hasScamSignal = SCAM_KEYWORDS.some((kw) => lower.includes(kw));
  const hasAbusiveSignal = ABUSIVE_KEYWORDS.some((kw) => lower.includes(kw));

  if (maskContacts) {
    const afterPhone = cleaned.replace(PHONE_REGEX, '[رابطہ چھپایا گیا]');
    const afterUrl = afterPhone.replace(URL_REGEX, '[لنک چھپایا گیا]');
    const afterHandle = afterUrl.replace(HANDLE_REGEX, '[رابطہ چھپایا گیا]');
    if (afterHandle !== cleaned) {
      masked = true;
      cleaned = afterHandle;
    }
  }

  return { cleaned, masked, hasScamSignal, hasAbusiveSignal };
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
  // Allow same-day jobs slightly earlier today up to 48 hours ahead
  return diffHours >= -12 && diffHours <= 48;
}

export function computeListingExpiryIso(urgency: JobUrgency, startDate: string, startTime = '08:00'): string {
  const now = Date.now();
  if (urgency === 'urgent' && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const timePart = /^\d{2}:\d{2}$/.test(startTime) ? startTime : '08:00';
    const dt = new Date(`${startDate}T${timePart}:00`);
    if (!Number.isNaN(dt.getTime())) {
      // Never expire an urgent listing in the past (e.g. posted after 10 AM for "Today 08:00")
      const minLiveUntil = now + 24 * 3600_000;
      const shiftGraceUntil = dt.getTime() + 6 * 3600_000;
      return new Date(Math.max(minLiveUntil, shiftGraceUntil)).toISOString();
    }
    return new Date(now + 48 * 3600_000).toISOString();
  }
  // Standard listings expire in 14 days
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
  city: 'Karachi' | 'Lahore',
  wageType: WageType = 'daily',
  durationDays = 1
): { min: number; max: number; hintUr: string; hintEn: string } {
  const base = BASE_DAILY_MARKET_RATES[skill] || BASE_DAILY_MARKET_RATES.helper;
  const cityFactor = city === 'Karachi' ? 1.04 : 0.98;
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
  const minFmt = min.toLocaleString('en-US');
  const maxFmt = max.toLocaleString('en-US');

  return {
    min,
    max,
    hintUr: `${city} میں ${skillMeta.ur} کا عام ریٹ: ${minFmt} – ${maxFmt} روپے (${unitUr})`,
    hintEn: `Typical ${skillMeta.en} rate in ${city}: PKR ${minFmt} – ${maxFmt} / ${unitEn}`,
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

/**
 * Deterministic Matching Agent scoring of a marketplace listing for a specific worker.
 */
export function scoreListingForWorker(job: JobDoc, worker?: WorkerProfileDoc | null): ListingFitScore {
  if (!worker) {
    return {
      score: job.urgency === 'urgent' ? 85 : 72,
      distanceKm: 5,
      reasonUr: 'آپ کے شہر میں تازہ کھلا کام',
      reasonEn: 'Fresh open listing in your city',
    };
  }

  const jobSkills = job.skills && job.skills.length > 0 ? job.skills : [job.skill];
  const matchedSkill = jobSkills.find((s) => worker.skills.includes(s));
  const skillPts = matchedSkill ? 40 : 8;

  const distanceKm = estimateAreaDistanceKm(worker.area, worker.city, job.area, job.city);
  let proxPts = 5;
  if (distanceKm <= 4) proxPts = 30;
  else if (distanceKm <= 8) proxPts = 24;
  else if (distanceKm <= 15) proxPts = 18;
  else if (worker.city === job.city) proxPts = 12;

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
  }
  if (distanceKm <= 12) {
    reasonsUr.push(`تقریباً ${distanceKm} کلومیٹر دور (${job.area})`);
    reasonsEn.push(`~${distanceKm} km away in ${job.area}`);
  } else if (worker.city === job.city) {
    reasonsUr.push(`آپ کے شہر ${job.city} میں`);
    reasonsEn.push(`In your city (${job.city})`);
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
