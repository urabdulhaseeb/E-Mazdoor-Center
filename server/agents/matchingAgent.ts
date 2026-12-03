import { Type } from '@google/genai';
import { getGeminiClient, TEXT_MODEL, withRetry } from '../geminiClient.ts';
import { type MatchableWorker, type MatchJobInput, rankWorkersForJob } from '../../shared/scoring.ts';
import type { MatchCandidateResult, PublicWorkerCard } from '../../shared/types.ts';
import { addAgentLog, getFlaggedUidSet, getSeededWorkersInternal } from '../store.ts';

export interface MatchingRequestInput {
  jobId: string;
  job: MatchJobInput;
  firestoreWorkers: PublicWorkerCard[];
  actorUid: string;
}

export interface MatchingResponseOutput {
  candidates: MatchCandidateResult[];
  widenedArea: boolean;
  widenedCity: boolean;
  searchRadiusKm: number;
  noteUr: string;
  noteEn: string;
}

export async function runMatchingAgent(input: MatchingRequestInput): Promise<MatchingResponseOutput> {
  const flaggedSet = getFlaggedUidSet();

  // Merge live Firestore workerDirectory entries + seeded Pakistani workers (dedup by uid)
  const workerMap = new Map<string, MatchableWorker>();

  for (const sw of getSeededWorkersInternal()) {
    workerMap.set(sw.uid, {
      uid: sw.uid,
      displayName: sw.displayName,
      skills: sw.skills,
      experienceYears: sw.experienceYears,
      area: sw.area,
      city: sw.city,
      availability: sw.availability,
      bookedDates: sw.bookedDates,
      avgRating: sw.avgRating,
      ratingCount: sw.ratingCount,
      jobsCompleted: sw.jobsCompleted,
      completionRate: sw.completionRate,
      noShows: sw.noShows,
      isAvailable: sw.isAvailable,
      flagged: sw.flagged || flaggedSet.has(sw.uid),
      isDemo: true,
      _wageMidpoint: Math.round((sw.privateWageMin + sw.privateWageMax) / 2),
    });
  }

  for (const fw of input.firestoreWorkers) {
    if (!fw?.uid) continue;
    workerMap.set(fw.uid, {
      ...fw,
      flagged: Boolean(fw.flagged) || flaggedSet.has(fw.uid),
    });
  }

  const ranked = rankWorkersForJob(Array.from(workerMap.values()), input.job, flaggedSet);

  // Use Gemini ONLY to write concise plain-language Urdu & English reasons per match
  const reasonMap = new Map<string, { reasonUr: string; reasonEn: string }>();

  if (ranked.matches.length > 0) {
    try {
      const ai = getGeminiClient();
      const summaryPayload = ranked.matches.map((m) => ({
        uid: m.worker.uid,
        name: m.worker.displayName,
        experienceYears: m.worker.experienceYears,
        rating: m.worker.ratingCount > 0 ? m.worker.avgRating : 'new',
        completionRate: m.worker.jobsCompleted > 0 ? `${m.worker.completionRate}%` : 'new',
        distanceKm: m.distanceKm,
        area: m.worker.area,
        score: m.score,
      }));

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: `Write a very short (max 12 words) plain-language match reason in Roman Urdu / Urdu AND English for each worker below. Never mention wages or private info. Example Urdu: "6 سال کا تجربہ، 4.7 ریٹنگ، 2 کلومیٹر دور".\nWorkers: ${JSON.stringify(summaryPayload)}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  uid: { type: Type.STRING },
                  reasonUr: { type: Type.STRING },
                  reasonEn: { type: Type.STRING },
                },
                required: ['uid', 'reasonUr', 'reasonEn'],
              },
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '[]').trim()) as Array<{
        uid: string;
        reasonUr: string;
        reasonEn: string;
      }>;
      for (const item of parsed) {
        if (item.uid && item.reasonUr && item.reasonEn) {
          reasonMap.set(item.uid, {
            reasonUr: item.reasonUr.slice(0, 220),
            reasonEn: item.reasonEn.slice(0, 220),
          });
        }
      }
    } catch (err) {
      console.error('MatchingAgent reason generation error:', err instanceof Error ? err.message : err);
    }
  }

  const candidates: MatchCandidateResult[] = ranked.matches.map((m) => {
    const generated = reasonMap.get(m.worker.uid);
    const ratingStr = m.worker.ratingCount > 0 ? `${m.worker.avgRating.toFixed(1)}★` : 'نیا مزدور';
    const ratingStrEn = m.worker.ratingCount > 0 ? `${m.worker.avgRating.toFixed(1)}★` : 'New worker';
    return {
      worker: m.worker,
      score: m.score,
      distanceKm: m.distanceKm,
      breakdown: m.breakdown,
      reasonUr:
        generated?.reasonUr ||
        `${m.worker.experienceYears} سال کا تجربہ، ${ratingStr}، ${m.distanceKm} کلومیٹر دور (${m.worker.area})`,
      reasonEn:
        generated?.reasonEn ||
        `${m.worker.experienceYears} yrs exp, ${ratingStrEn}, ${m.distanceKm} km away (${m.worker.area})`,
    };
  });

  addAgentLog({
    agentName: 'MatchingAgent',
    action: ranked.widenedArea ? 'rank_workers_widened' : 'rank_workers',
    inputSummary: `Job ${input.job.skill} x${input.job.headcount} in ${input.job.area}, ${input.job.city} on ${input.job.date}`,
    outputSummary: `Matched ${candidates.length} workers (radius ${ranked.searchRadiusKm}km). Top: ${candidates
      .slice(0, 3)
      .map((c) => `${c.worker.displayName} (${c.score}/100)`)
      .join(', ')}`,
    relatedId: input.jobId,
    actorUid: input.actorUid,
  });

  return {
    candidates,
    widenedArea: ranked.widenedArea,
    widenedCity: ranked.widenedCity,
    searchRadiusKm: ranked.searchRadiusKm,
    noteUr: ranked.noteUr,
    noteEn: ranked.noteEn,
  };
}
