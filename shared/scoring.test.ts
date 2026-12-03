import { describe, expect, it } from 'vitest';
import { computeWorkerScore, type MatchableWorker, rankWorkersForJob } from './scoring.ts';
import { buildSyntheticEmail, normalizePakistanPhone, normalizeSkill } from './taxonomy.ts';
import { parseUrduNumber, resolveRelativeDate } from '../server/geminiClient.ts';

const baseWorkers: MatchableWorker[] = [
  {
    uid: 'w_close_top',
    displayName: 'Tariq Mason',
    skills: ['mason'],
    experienceYears: 8,
    area: 'Gulshan-e-Iqbal',
    city: 'Karachi',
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
    area: 'Gulshan-e-Iqbal',
    city: 'Karachi',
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
    area: 'Gulshan-e-Iqbal',
    city: 'Karachi',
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
    area: 'Gulshan-e-Iqbal',
    city: 'Karachi',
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
    uid: 'w_far_karachi',
    displayName: 'Malir Mason',
    skills: ['mason'],
    experienceYears: 6,
    area: 'Malir',
    city: 'Karachi',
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
    area: 'Gulshan-e-Iqbal',
    city: 'Karachi',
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

describe('Matching Agent Deterministic Scoring Engine', () => {
  it('excludes flagged, booked-on-date, and wrong-skill workers', () => {
    const res = rankWorkersForJob(baseWorkers, {
      skill: 'mason',
      area: 'Gulshan-e-Iqbal',
      city: 'Karachi',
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
    expect(res.widenedArea).toBe(false);
  });

  it('gives unrated new workers a fair neutral default rating & completion score', () => {
    const scored = computeWorkerScore(baseWorkers[1], {
      skill: 'mason',
      area: 'Gulshan-e-Iqbal',
      city: 'Karachi',
      date: '2026-12-02',
      headcount: 1,
      offeredWage: 3500,
    });
    expect(scored.breakdown.rating).toBeGreaterThanOrEqual(18);
    expect(scored.breakdown.completion).toBeGreaterThanOrEqual(15);
    expect(scored.score).toBeGreaterThanOrEqual(75);
  });

  it('widens search radius automatically when local workers are fewer than headcount', () => {
    const res = rankWorkersForJob(baseWorkers, {
      skill: 'mason',
      area: 'Gulshan-e-Iqbal',
      city: 'Karachi',
      date: '2026-12-02',
      headcount: 3, // Needs 3 masons, only 2 are within 8km
      offeredWage: 3500,
    });
    expect(res.widenedArea).toBe(true);
    expect(res.matches.map((m) => m.worker.uid)).toContain('w_far_karachi');
  });

  it('strips server-only _wageMidpoint from returned public worker cards', () => {
    const res = rankWorkersForJob(baseWorkers, {
      skill: 'mason',
      area: 'Gulshan-e-Iqbal',
      city: 'Karachi',
      date: '2026-12-02',
      headcount: 1,
      offeredWage: 3500,
    });
    for (const m of res.matches) {
      expect('_wageMidpoint' in m.worker).toBe(false);
    }
  });
});

describe('Urdu Taxonomy, Numbers & Phone Normalization', () => {
  it('normalizes Urdu and English skill variants', () => {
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
