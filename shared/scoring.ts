import { estimateDistanceKm, type SkillId } from './taxonomy.ts';
import type { PublicWorkerCard } from './types.ts';

export interface MatchableWorker extends PublicWorkerCard {
  /** Optional server-only wage band midpoint for 5% wageFit computation (NEVER returned to client!) */
  _wageMidpoint?: number;
}

export interface MatchJobInput {
  skill: SkillId;
  area: string;
  city: 'Karachi' | 'Lahore';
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
  widenedArea: boolean;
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

/**
 * Deterministic Matching Score (0..100):
 * - Hard filters: skill match, not flagged, not booked on job date
 * - Proximity / same-area: 30%
 * - Average rating: 25% (neutral 3.75/5 = 18.75 pts for unrated new workers)
 * - Job completion rate: 20% (neutral 80% = 16 pts for new workers with 0 jobs)
 * - Experience: 10% (caps at 10 years)
 * - Availability on date: 10%
 * - Wage fit: 5%
 */
export function computeWorkerScore(worker: MatchableWorker, job: MatchJobInput): { score: number; distanceKm: number; breakdown: ScoreBreakdown } {
  const distanceKm = estimateDistanceKm(worker.area, worker.city, job.area, job.city);

  // 1. Proximity (30 pts)
  let proximity = 0;
  if (worker.city === job.city) {
    if (worker.area.toLowerCase() === job.area.toLowerCase() || distanceKm <= 1.5) {
      proximity = 30;
    } else if (distanceKm <= 5) {
      proximity = 26;
    } else if (distanceKm <= 10) {
      proximity = 21;
    } else if (distanceKm <= 18) {
      proximity = 15;
    } else {
      proximity = 10;
    }
  } else {
    // Different city fallback only when widened
    proximity = 3;
  }

  // 2. Average rating (25 pts) — neutral default for new workers so they are not buried
  const effectiveRating = worker.ratingCount > 0 ? Math.max(1, Math.min(5, worker.avgRating)) : 3.75;
  const rating = Math.round((effectiveRating / 5) * 25 * 10) / 10;

  // 3. Completion rate (20 pts) — neutral 80% for new workers
  const effectiveCompletion = worker.jobsCompleted > 0 ? Math.max(0, Math.min(100, worker.completionRate)) : 80;
  const completion = Math.round((effectiveCompletion / 100) * 20 * 10) / 10;

  // 4. Experience (10 pts) — scales linearly up to 10 years
  const cappedExp = Math.max(0, Math.min(10, worker.experienceYears));
  const experience = Math.round((cappedExp / 10) * 10 * 10) / 10;

  // 5. Availability on date (10 pts)
  const availableOnDate = isWorkerAvailableOnDate(worker, job.date);
  const availability = availableOnDate ? 10 : 3;

  // 6. Wage fit (5 pts) — uses server-only midpoint if provided, neutral 3.5 otherwise
  let wageFit = 3.5;
  if (typeof worker._wageMidpoint === 'number' && worker._wageMidpoint > 0 && job.offeredWage > 0) {
    const ratio = job.offeredWage / worker._wageMidpoint;
    if (ratio >= 1.0) {
      wageFit = 5;
    } else if (ratio >= 0.9) {
      wageFit = 4;
    } else if (ratio >= 0.8) {
      wageFit = 2.5;
    } else {
      wageFit = 1;
    }
  }

  const total = Math.round(Math.min(100, Math.max(0, proximity + rating + completion + experience + availability + wageFit)));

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
  const { _wageMidpoint: _ignored, ...publicCard } = worker;
  return publicCard;
}

/**
 * Ranks eligible workers with progressive area widening if fewer than `headcount` match locally:
 * Step 1: <= 8 km in same city
 * Step 2: <= 20 km in same city
 * Step 3: Entire same city
 * Step 4: Any city (if still fewer than needed)
 */
export function rankWorkersForJob(
  workers: MatchableWorker[],
  job: MatchJobInput,
  flaggedUids: Set<string> = new Set()
): MatchComputationResult {
  // Hard exclusions:
  // 1. Flagged by Trust Agent
  // 2. Already booked on job.date
  // 3. Missing required skill
  const eligible = workers.filter((w) => {
    if (w.flagged || flaggedUids.has(w.uid)) return false;
    if (!w.skills.includes(job.skill)) return false;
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
  const steps: Array<{ radius: number; sameCityOnly: boolean; labelUr: string; labelEn: string }> = [
    {
      radius: 8,
      sameCityOnly: true,
      labelUr: `${job.area} کے قریب (8 کلومیٹر کے اندر) موزوں مزدور مل گئے ہیں۔`,
      labelEn: `Found matching workers near ${job.area} (within 8 km).`,
    },
    {
      radius: 20,
      sameCityOnly: true,
      labelUr: `${job.area} میں کم مزدور تھے، اس لیے دائرہ بڑھا کر 20 کلومیٹر (${job.city}) کیا گیا ہے۔`,
      labelEn: `Fewer workers were near ${job.area}, so search widened to 20 km across ${job.city}.`,
    },
    {
      radius: 60,
      sameCityOnly: true,
      labelUr: `قریبی علاقوں میں مطلوبہ تعداد پوری نہ ہوئی، اس لیے پورے ${job.city} سے مزدور تلاش کیے گئے ہیں۔`,
      labelEn: `Not enough nearby workers; search widened to all of ${job.city}.`,
    },
    {
      radius: 1500,
      sameCityOnly: false,
      labelUr: `${job.city} میں مطلوبہ تعداد پوری نہ ہوئی، اس لیے دوسرے شہروں کے دستیاب مزدور بھی دکھائے جا رہے ہیں۔`,
      labelEn: `Not enough workers in ${job.city}; search widened to include other cities.`,
    },
  ];

  let chosen: ScoredWorker[] = [];
  let chosenStepIndex = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const filtered = allScored.filter((item) => {
      if (step.sameCityOnly && item.worker.city !== job.city) return false;
      return item.distanceKm <= step.radius;
    });
    chosen = filtered;
    chosenStepIndex = i;
    if (filtered.length >= needed) {
      break;
    }
  }

  const finalStep = steps[chosenStepIndex];
  return {
    matches: chosen.slice(0, 12),
    searchRadiusKm: finalStep.radius,
    widenedArea: chosenStepIndex >= 1,
    widenedCity: chosenStepIndex >= 3,
    noteUr:
      chosen.length === 0
        ? 'اس ہنر کے لیے فی الحال کوئی دستیاب مزدور نہیں ملا۔'
        : finalStep.labelUr,
    noteEn:
      chosen.length === 0
        ? 'No available workers found for this skill right now.'
        : finalStep.labelEn,
  };
}
