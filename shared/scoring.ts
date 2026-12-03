import {
  estimateCityDistanceKm,
  getLocalizedCityName,
  getProvinceLabel,
  normalizeCityValue,
  type ProvinceId,
} from './cities.ts';
import { fuzzyCustomSkillSimilarity, type SkillId } from './taxonomy.ts';
import type { CustomSkillEntry, GeoCoords, PublicWorkerCard } from './types.ts';

export interface MatchableWorker extends PublicWorkerCard {
  /** Optional server-only wage band midpoint for 5% wageFit computation (NEVER returned to client!) */
  _wageMidpoint?: number;
  /** Optional server-only private coords for proximity math (NEVER returned to client!) */
  _coords?: GeoCoords | null;
}

export interface MatchJobInput {
  skill: SkillId;
  customSkills?: CustomSkillEntry[];
  city: string;
  province?: ProvinceId;
  localityHint?: string;
  coords?: GeoCoords | null;
  date: string; // YYYY-MM-DD
  headcount: number;
  offeredWage: number;
}

export interface ScoreBreakdown {
  proximity: number;    // max 30
  rating: number;       // max 25
  completion: number;   // max 20
  experience: number;   // max 10
  availability: number; // max 10
  wageFit: number;      // max 5
}

export interface ScoredWorker {
  worker: PublicWorkerCard;
  score: number;
  distanceKm: number;
  breakdown: ScoreBreakdown;
}

export interface MatchComputationResult {
  matches: ScoredWorker[];
  searchRadiusKm: number;
  widenedProvince: boolean;
  widenedCity: boolean;
  noteUr: string;
  noteEn: string;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function isWorkerAvailableOnDate(worker: MatchableWorker, isoDate: string): boolean {
  if (!worker.isAvailable) return false;
  if (worker.bookedDates && worker.bookedDates.includes(isoDate)) return false;
  if (!worker.availability || worker.availability.length === 0) return true;
  if (worker.availability.some((a) => a.toLowerCase() === 'daily' || a.toLowerCase() === 'rozana')) {
    return true;
  }
  const parsed = new Date(`${isoDate}T08:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return true;
  const dayName = WEEKDAY_NAMES[parsed.getUTCDay()];
  return worker.availability.some((a) => a.toLowerCase().startsWith(dayName.toLowerCase()));
}

function workerHasRequiredSkill(worker: MatchableWorker, job: MatchJobInput): { eligible: boolean; exact: boolean } {
  if (worker.skills.includes(job.skill)) {
    return { eligible: true, exact: true };
  }
  // If worker's custom skill maps to job.skill
  if ((worker.customSkills || []).some((cs) => cs.mappedSkillId === job.skill)) {
    return { eligible: true, exact: false };
  }
  // If job has custom skills, check worker mapped skills or fuzzy similarity
  if (job.customSkills && job.customSkills.length > 0) {
    for (const jcs of job.customSkills) {
      if (jcs.mappedSkillId && worker.skills.includes(jcs.mappedSkillId)) {
        return { eligible: true, exact: true };
      }
      for (const wcs of worker.customSkills || []) {
        if (
          wcs.normalizedKey === jcs.normalizedKey ||
          (wcs.mappedSkillId && jcs.mappedSkillId && wcs.mappedSkillId === jcs.mappedSkillId)
        ) {
          return { eligible: true, exact: true };
        }
        if (fuzzyCustomSkillSimilarity(wcs.text, jcs.text) >= 0.55) {
          return { eligible: true, exact: false };
        }
      }
    }
  }
  return { eligible: false, exact: false };
}

function isWorkerWillingInCity(worker: MatchableWorker, jobCityId: string, jobProvince: ProvinceId): boolean {
  const normWorker = normalizeCityValue(worker.city, worker.province);
  if (normWorker.cityId === jobCityId) return true;
  const scope = worker.willingToWorkIn?.scope || 'home_only';
  if (scope === 'pakistan') return true;
  if (scope === 'province' && normWorker.province === jobProvince) return true;
  if (scope === 'cities' && Array.isArray(worker.willingToWorkIn?.cities)) {
    return worker.willingToWorkIn.cities.some(
      (c) => normalizeCityValue(c, normWorker.province).cityId === jobCityId
    );
  }
  return false;
}

/**
 * Deterministic Matching Score (0..100):
 * - Hard filters: skill match (or mapped/fuzzy custom skill), not flagged, not booked on job date
 * - Proximity / same-city / willing-to-travel / same-province: 30%
 * - Average rating: 25% (neutral 3.75/5 = 18.75 pts for unrated new workers)
 * - Job completion rate: 20% (neutral 80% = 16 pts for new workers with 0 jobs)
 * - Experience: 10% (caps at 10 years)
 * - Availability on date: 10%
 * - Wage fit: 5%
 */
export function computeWorkerScore(
  worker: MatchableWorker,
  job: MatchJobInput
): { score: number; distanceKm: number; breakdown: ScoreBreakdown } {
  const normWorker = normalizeCityValue(worker.city, worker.province);
  const normJob = normalizeCityValue(job.city, job.province);

  const sameCity = normWorker.cityId === normJob.cityId;
  const sameProvince = normWorker.province === normJob.province;
  const willingMatch = !sameCity && isWorkerWillingInCity(worker, normJob.cityId, normJob.province);

  const distanceKm = estimateCityDistanceKm({
    cityA: worker.city,
    provinceA: normWorker.province,
    coordsA: worker._coords,
    localityA: worker.localityHint,
    cityB: job.city,
    provinceB: normJob.province,
    coordsB: job.coords,
    localityB: job.localityHint,
  });

  // 1. Proximity (30 pts): same city > willingToWorkIn match > same province > cross-province
  let proximity = 3;
  if (sameCity) {
    if (distanceKm <= 2.5) proximity = 30;
    else if (distanceKm <= 8) proximity = 27;
    else if (distanceKm <= 20) proximity = 24;
    else proximity = 21;
  } else if (willingMatch) {
    proximity = distanceKm <= 80 ? 19 : 16;
  } else if (sameProvince) {
    proximity = distanceKm <= 120 ? 13 : 9;
  } else {
    proximity = 3;
  }

  // 2. Average rating (25 pts)
  const effectiveRating = worker.ratingCount > 0 ? Math.max(1, Math.min(5, worker.avgRating)) : 3.75;
  const rating = Math.round((effectiveRating / 5) * 25 * 10) / 10;

  // 3. Completion rate (20 pts)
  const effectiveCompletion = worker.jobsCompleted > 0 ? Math.max(0, Math.min(100, worker.completionRate)) : 80;
  const completion = Math.round((effectiveCompletion / 100) * 20 * 10) / 10;

  // 4. Experience (10 pts)
  const cappedExp = Math.max(0, Math.min(10, worker.experienceYears));
  const experience = Math.round((cappedExp / 10) * 10 * 10) / 10;

  // 5. Availability on date (10 pts)
  const availableOnDate = isWorkerAvailableOnDate(worker, job.date);
  const availability = availableOnDate ? 10 : 3;

  // 6. Wage fit (5 pts)
  let wageFit = 3.5;
  if (typeof worker._wageMidpoint === 'number' && worker._wageMidpoint > 0 && job.offeredWage > 0) {
    const ratio = job.offeredWage / worker._wageMidpoint;
    if (ratio >= 1.0) wageFit = 5;
    else if (ratio >= 0.9) wageFit = 4;
    else if (ratio >= 0.8) wageFit = 2.5;
    else wageFit = 1;
  }

  const skillCheck = workerHasRequiredSkill(worker, job);
  const customSkillPenalty = skillCheck.exact ? 0 : 4;

  const total = Math.round(
    Math.min(100, Math.max(0, proximity + rating + completion + experience + availability + wageFit - customSkillPenalty))
  );

  return {
    score: total,
    distanceKm,
    breakdown: {
      proximity,
      rating,
      completion,
      experience,
      availability,
      wageFit,
    },
  };
}

function stripPrivateFields(worker: MatchableWorker): PublicWorkerCard {
  const { _wageMidpoint: _w, _coords: _c, ...publicCard } = worker;
  return publicCard;
}

/**
 * Ranks eligible workers across Pakistan with ranked geographic scope:
 * Tier 1: Same city (or workers who explicitly added this city in willingToWorkIn)
 * Tier 2: Same province
 * Tier 3: Across Pakistan (if still fewer than needed)
 */
export function rankWorkersForJob(
  workers: MatchableWorker[],
  job: MatchJobInput,
  flaggedUids: Set<string> = new Set()
): MatchComputationResult {
  const normJob = normalizeCityValue(job.city, job.province);
  const cityUr = getLocalizedCityName(job.city, 'ur', normJob.province);
  const cityEn = getLocalizedCityName(job.city, 'en', normJob.province);
  const provUr = getProvinceLabel(normJob.province, 'ur');
  const provEn = getProvinceLabel(normJob.province, 'en');

  const eligible = workers.filter((w) => {
    if (w.flagged || flaggedUids.has(w.uid)) return false;
    if (!workerHasRequiredSkill(w, job).eligible) return false;
    if (w.bookedDates && w.bookedDates.includes(job.date)) return false;
    return true;
  });

  const allScored: ScoredWorker[] = eligible.map((w) => {
    const { score, distanceKm, breakdown } = computeWorkerScore(w, job);
    return {
      worker: stripPrivateFields(w),
      score,
      distanceKm,
      breakdown,
    };
  });

  allScored.sort((a, b) => b.score - a.score || a.distanceKm - b.distanceKm);

  const needed = Math.max(1, job.headcount);
  const tiers: Array<{
    filter: (item: ScoredWorker) => boolean;
    radius: number;
    labelUr: string;
    labelEn: string;
  }> = [
    {
      radius: 25,
      filter: (item) => {
        const nw = normalizeCityValue(item.worker.city, item.worker.province);
        return nw.cityId === normJob.cityId;
      },
      labelUr: `${cityUr} میں مطلوبہ مزدور مل گئے ہیں۔`,
      labelEn: `Found matching workers in ${cityEn}.`,
    },
    {
      radius: 80,
      filter: (item) => isWorkerWillingInCity(item.worker, normJob.cityId, normJob.province),
      labelUr: `${cityUr} اور آنے کے لیے تیار مزدور شامل کیے گئے ہیں۔`,
      labelEn: `Included ${cityEn} workers and those willing to travel here.`,
    },
    {
      radius: 300,
      filter: (item) => {
        const nw = normalizeCityValue(item.worker.city, item.worker.province);
        return isWorkerWillingInCity(item.worker, normJob.cityId, normJob.province) || nw.province === normJob.province;
      },
      labelUr: `${cityUr} میں کم مزدور تھے، اس لیے ${provUr} کے دیگر شہروں کو بھی شامل کیا گیا ہے۔`,
      labelEn: `Fewer workers in ${cityEn}, so nearby cities in ${provEn} were included.`,
    },
    {
      radius: 1500,
      filter: () => true,
      labelUr: `${provUr} میں تعداد پوری نہ ہوئی، اس لیے پورے پاکستان سے دستیاب مزدور دکھائے جا رہے ہیں۔`,
      labelEn: `Widened search across Pakistan to find available workers.`,
    },
  ];

  let chosen: ScoredWorker[] = [];
  let chosenStepIndex = 0;

  for (let i = 0; i < tiers.length; i++) {
    const tier = tiers[i];
    const filtered = allScored.filter(tier.filter);
    chosen = filtered;
    chosenStepIndex = i;
    if (filtered.length >= needed) {
      break;
    }
  }

  const finalTier = tiers[chosenStepIndex];
  return {
    matches: chosen.slice(0, 12),
    searchRadiusKm: finalTier.radius,
    widenedProvince: chosenStepIndex >= 2,
    widenedCity: chosenStepIndex >= 1,
    noteUr:
      chosen.length === 0
        ? 'اس ہنر کے لیے فی الحال کوئی دستیاب مزدور نہیں ملا۔'
        : finalTier.labelUr,
    noteEn:
      chosen.length === 0
        ? 'No available workers found for this skill right now.'
        : finalTier.labelEn,
  };
}
