import { describe, expect, it } from 'vitest';
import { computeWorkerScore, type MatchableWorker, rankWorkersForJob } from './scoring.ts';
import {
  buildSyntheticEmail,
  normalizePakistanPhone,
  normalizeSkill,
  PAKISTAN_CITIES,
  PROVINCES,
  resolveCityFromTextOrSpeech,
  sanitizeCustomSkillInput,
} from './taxonomy.ts';
import {
  extractLocalityHintFromAddress,
  sanitizeAddressText,
  scoreListingForWorker,
} from './marketplace.ts';
import { parseUrduNumber, resolveRelativeDate } from '../server/geminiClient.ts';
import type { JobDoc, WorkerProfileDoc } from './types.ts';

const baseWorkers: MatchableWorker[] = [
  {
    uid: 'w_close_top',
    displayName: 'Tariq Mason',
    skills: ['mason'],
    experienceYears: 8,
    city: 'Karachi',
    province: 'sindh',
    localityHint: 'Gulshan-e-Iqbal',
    availability: ['daily'],
    bookedDates: [],
    avgRating: 4.8,
    ratingCount: 20,
    jobsCompleted: 25,
    completionRate: 96,
    noShows: 0,
    isAvailable: true,
    flagged: false,
    _wageMidpoint: 3400,
  },
  {
    uid: 'w_new_unrated',
    displayName: 'Bilal New Mason',
    skills: ['mason'],
    experienceYears: 3,
    city: 'Karachi',
    province: 'sindh',
    localityHint: 'Gulshan-e-Iqbal',
    availability: ['daily'],
    bookedDates: [],
    avgRating: 0,
    ratingCount: 0,
    jobsCompleted: 0,
    completionRate: 0,
    noShows: 0,
    isAvailable: true,
    flagged: false,
    _wageMidpoint: 3000,
  },
  {
    uid: 'w_flagged',
    displayName: 'Flagged Mason',
    skills: ['mason'],
    experienceYears: 10,
    city: 'Karachi',
    province: 'sindh',
    availability: ['daily'],
    bookedDates: [],
    avgRating: 4.9,
    ratingCount: 30,
    jobsCompleted: 30,
    completionRate: 100,
    noShows: 0,
    isAvailable: true,
    flagged: true,
  },
  {
    uid: 'w_booked',
    displayName: 'Booked Mason',
    skills: ['mason'],
    experienceYears: 10,
    city: 'Karachi',
    province: 'sindh',
    availability: ['daily'],
    bookedDates: ['2026-12-02'],
    avgRating: 4.9,
    ratingCount: 30,
    jobsCompleted: 30,
    completionRate: 100,
    noShows: 0,
    isAvailable: true,
    flagged: false,
  },
  {
    uid: 'w_willing_lahore',
    displayName: 'Hassan Willing Traveler',
    skills: ['mason'],
    experienceYears: 6,
    city: 'Faisalabad',
    province: 'punjab',
    willingToWorkIn: { scope: 'cities', cities: ['Karachi'] },
    availability: ['daily'],
    bookedDates: [],
    avgRating: 4.6,
    ratingCount: 12,
    jobsCompleted: 14,
    completionRate: 94,
    noShows: 0,
    isAvailable: true,
    flagged: false,
  },
  {
    uid: 'w_same_province',
    displayName: 'Sajid Hyderabad',
    skills: ['mason'],
    experienceYears: 5,
    city: 'Hyderabad',
    province: 'sindh',
    willingToWorkIn: { scope: 'province', cities: [] },
    availability: ['daily'],
    bookedDates: [],
    avgRating: 4.5,
    ratingCount: 10,
    jobsCompleted: 12,
    completionRate: 92,
    noShows: 0,
    isAvailable: true,
    flagged: false,
  },
  {
    uid: 'w_wrong_skill',
    displayName: 'Painter Only',
    skills: ['painter'],
    experienceYears: 9,
    city: 'Karachi',
    province: 'sindh',
    availability: ['daily'],
    bookedDates: [],
    avgRating: 5.0,
    ratingCount: 50,
    jobsCompleted: 50,
    completionRate: 100,
    noShows: 0,
    isAvailable: true,
    flagged: false,
  },
];

describe('Matching Agent Nationwide Scoring Engine', () => {
  it('excludes flagged, booked-on-date, and wrong-skill workers', () => {
    const res = rankWorkersForJob(baseWorkers, {
      skill: 'mason',
      city: 'Karachi',
      province: 'sindh',
      date: '2026-12-02',
      headcount: 2,
      offeredWage: 3500,
    });

    const ids = res.matches.map((m) => m.worker.uid);
    expect(ids).toContain('w_close_top');
    expect(ids).toContain('w_new_unrated');
    expect(ids).not.toContain('w_flagged');
    expect(ids).not.toContain('w_booked');
    expect(ids).not.toContain('w_wrong_skill');
    expect(res.widenedCity).toBe(false);
    expect(res.widenedProvince).toBe(false);
  });

  it('gives unrated new workers a fair neutral default rating & completion score', () => {
    const scored = computeWorkerScore(baseWorkers[1], {
      skill: 'mason',
      city: 'Karachi',
      province: 'sindh',
      date: '2026-12-02',
      headcount: 1,
      offeredWage: 3500,
    });
    expect(scored.breakdown.rating).toBeGreaterThanOrEqual(18);
    expect(scored.breakdown.completion).toBeGreaterThanOrEqual(15);
    expect(scored.score).toBeGreaterThanOrEqual(75);
  });

  it('widens scope to willing-to-travel and province workers when local workers are fewer than headcount', () => {
    const res = rankWorkersForJob(baseWorkers, {
      skill: 'mason',
      city: 'Karachi',
      province: 'sindh',
      date: '2026-12-02',
      headcount: 4,
      offeredWage: 3500,
    });
    expect(res.widenedCity).toBe(true);
    const ids = res.matches.map((m) => m.worker.uid);
    expect(ids).toContain('w_willing_lahore');
    expect(ids).toContain('w_same_province');
  });

  it('strips server-only _wageMidpoint from returned public worker cards', () => {
    const res = rankWorkersForJob(baseWorkers, {
      skill: 'mason',
      city: 'Karachi',
      province: 'sindh',
      date: '2026-12-02',
      headcount: 1,
      offeredWage: 3500,
    });
    for (const m of res.matches) {
      expect('_wageMidpoint' in m.worker).toBe(false);
    }
  });
});

describe('Pakistan-Wide Cities, WillingToWorkIn & Marketplace Listing Fit', () => {
  it('covers all 7 provinces/regions and resolves English, Urdu, and Roman Urdu spellings', () => {
    expect(PROVINCES.length).toBe(7);
    expect(PAKISTAN_CITIES.length).toBeGreaterThanOrEqual(105);

    expect(resolveCityFromTextOrSpeech('Mooltan')?.city?.id).toBe('multan');
    expect(resolveCityFromTextOrSpeech('Pindi')?.city?.id).toBe('rawalpindi');
    expect(resolveCityFromTextOrSpeech('ملتان')?.city?.id).toBe('multan');
    expect(resolveCityFromTextOrSpeech('Peshawer')?.city?.id).toBe('peshawar');
    expect(resolveCityFromTextOrSpeech('Skardu')?.city?.province).toBe('gb');
    expect(resolveCityFromTextOrSpeech('Muzaffarabad')?.city?.province).toBe('ajk');
  });

  it('scores same city highest, followed by willingToWorkIn city / province / pakistan', () => {
    const job: JobDoc = {
      id: 'job_multan',
      contractorId: 'c1',
      contractorName: 'Contractor',
      skill: 'electrician',
      skills: ['electrician'],
      headcount: 2,
      filledCount: 0,
      city: 'Multan',
      cityId: 'multan',
      province: 'punjab',
      date: '2026-12-05',
      startTime: '08:00',
      durationDays: 1,
      offeredWage: 3200,
      wageMin: 3000,
      wageMax: 3500,
      notes: '',
      invitedWorkerIds: [],
      status: 'open',
    };

    const sameCityWorker: WorkerProfileDoc = {
      uid: 'w1',
      displayName: 'W1',
      skills: ['electrician'],
      experienceYears: 4,
      city: 'Multan',
      province: 'punjab',
      wageMin: 2800,
      wageMax: 3400,
      availability: ['daily'],
      avgRating: 4.5,
      ratingCount: 5,
      jobsCompleted: 5,
      completionRate: 100,
      noShows: 0,
      isAvailable: true,
      flagged: false,
    };

    const provinceWorker: WorkerProfileDoc = {
      ...sameCityWorker,
      uid: 'w2',
      city: 'Lahore',
      willingToWorkIn: { scope: 'province', cities: [] },
    };

    const pakistanWorker: WorkerProfileDoc = {
      ...sameCityWorker,
      uid: 'w3',
      city: 'Karachi',
      province: 'sindh',
      willingToWorkIn: { scope: 'pakistan', cities: [] },
    };

    const s1 = scoreListingForWorker(job, sameCityWorker);
    const s2 = scoreListingForWorker(job, provinceWorker);
    const s3 = scoreListingForWorker(job, pakistanWorker);
    expect(s1.score).toBeGreaterThan(s2.score);
    expect(s2.score).toBeGreaterThan(s3.score);
  });
});

describe('Custom Skills, Address Sanitization & Urdu Normalization', () => {
  it('sanitizes, normalizes, and caps custom skills cleanly', () => {
    const entry = sanitizeCustomSkillInput('  AC & Fridge Repair!! ');
    expect(entry.ok).toBe(true);
    if (entry.ok) {
      expect(entry.text).toBe('AC & Fridge Repair');
      expect(entry.normalizedKey).toBe('ac_fridge_repair');
      expect(entry.id).toBe('custom_ac_fridge_repair');
    }
    const emptyRes = sanitizeCustomSkillInput('   ');
    expect(emptyRes.ok).toBe(false);
  });

  it('sanitizes full address and extracts locality hints cleanly', () => {
    const clean = sanitizeAddressText('  House 12, Street 4,\nModel Town,   Lahore  ');
    expect(clean).toBe('House 12, Street 4, Model Town, Lahore');
    const hint = extractLocalityHintFromAddress(clean);
    expect(hint).toContain('Model Town');
  });

  it('normalizes Urdu and English core skill variants', () => {
    expect(normalizeSkill('rajmistri')).toBe('mason');
    expect(normalizeSkill('بجلی والا')).toBe('electrician');
    expect(normalizeSkill('rang-saaz')).toBe('painter');
    expect(normalizeSkill('nalka wala')).toBe('plumber');
    expect(normalizeSkill('barhai')).toBe('carpenter');
  });

  it('parses spoken Urdu numbers accurately', () => {
    expect(parseUrduNumber('saarhe teen hazaar')).toBe(3500);
    expect(parseUrduNumber('do hazar paanch sau')).toBe(2500);
    expect(parseUrduNumber('dhai hazar rupay')).toBe(2500);
    expect(parseUrduNumber('Rs 3,800')).toBe(3800);
  });

  it('resolves relative Urdu dates like kal and parson', () => {
    const base = new Date('2026-12-01T10:00:00Z');
    expect(resolveRelativeDate('kal', base)).toBe('2026-12-02');
    expect(resolveRelativeDate('parson', base)).toBe('2026-12-03');
    expect(resolveRelativeDate('aaj', base)).toBe('2026-12-01');
  });

  it('normalizes Pakistani phone numbers and builds synthetic role emails', () => {
    const phone = normalizePakistanPhone('0300-1234567');
    expect(phone).toBe('+923001234567');
    expect(buildSyntheticEmail(phone!, 'worker')).toBe('923001234567@worker.emazdoor.app');
    expect(buildSyntheticEmail(phone!, 'contractor')).toBe('923001234567@contractor.emazdoor.app');
  });
});
