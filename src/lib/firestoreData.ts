import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  ApplicationDoc,
  ApplicationStatus,
  ContractorProfileDoc,
  ConversationDoc,
  DealDoc,
  DealTerms,
  DisputeDoc,
  DisputeStatement,
  DurationUnit,
  JobDoc,
  JobExtras,
  JobImageDoc,
  JobStatus,
  JobUrgency,
  MessageDoc,
  NegotiationDoc,
  NotificationType,
  OfferDoc,
  PublicWorkerCard,
  RatingDoc,
  WageType,
  WorkerProfileDoc,
} from '../../shared/types.ts';
import type { SkillId } from '../../shared/taxonomy.ts';
import { computeDurationDays, computeListingExpiryIso, formatWageRange } from '../../shared/marketplace.ts';
import type { CompressedImageResult } from './imageCompress.ts';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function saveWorkerProfileAndDirectory(profile: Omit<WorkerProfileDoc, 'updatedAt'>): Promise<void> {
  const profilePath = `workerProfiles/${profile.uid}`;
  const dirPath = `workerDirectory/${profile.uid}`;
  const nowTs = serverTimestamp();

  // Private owner profile (includes wageMin & wageMax)
  const fullPayload = {
    uid: profile.uid,
    displayName: profile.displayName.slice(0, 100),
    skills: profile.skills.slice(0, 8),
    experienceYears: Math.max(0, Math.min(60, Math.round(profile.experienceYears))),
    area: profile.area.slice(0, 100),
    city: profile.city,
    wageMin: Math.max(500, Math.min(25000, Math.round(profile.wageMin))),
    wageMax: Math.max(profile.wageMin, Math.min(30000, Math.round(profile.wageMax))),
    availability: profile.availability.slice(0, 10),
    bookedDates: (profile.bookedDates || []).slice(0, 60),
    avgRating: profile.avgRating || 0,
    ratingCount: profile.ratingCount || 0,
    jobsCompleted: profile.jobsCompleted || 0,
    completionRate: profile.completionRate || 0,
    noShows: profile.noShows || 0,
    isAvailable: Boolean(profile.isAvailable),
    flagged: Boolean(profile.flagged),
    introTranscript: (profile.introTranscript || '').slice(0, 500),
    updatedAt: nowTs,
  };

  // Public matching directory card — NEVER contains wageMin, wageMax, or phone!
  const directoryPayload = {
    uid: fullPayload.uid,
    displayName: fullPayload.displayName,
    skills: fullPayload.skills,
    experienceYears: fullPayload.experienceYears,
    area: fullPayload.area,
    city: fullPayload.city,
    availability: fullPayload.availability,
    bookedDates: fullPayload.bookedDates,
    avgRating: fullPayload.avgRating,
    ratingCount: fullPayload.ratingCount,
    jobsCompleted: fullPayload.jobsCompleted,
    completionRate: fullPayload.completionRate,
    noShows: fullPayload.noShows,
    isAvailable: fullPayload.isAvailable,
    flagged: fullPayload.flagged,
    updatedAt: nowTs,
  };

  try {
    await setDoc(doc(db, 'workerProfiles', profile.uid), fullPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  try {
    await setDoc(doc(db, 'workerDirectory', profile.uid), directoryPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, dirPath);
  }
}

export async function toggleWorkerAvailability(uid: string, isAvailable: boolean): Promise<void> {
  const nowTs = serverTimestamp();
  try {
    await updateDoc(doc(db, 'workerProfiles', uid), { isAvailable, updatedAt: nowTs });
    await updateDoc(doc(db, 'workerDirectory', uid), { isAvailable, updatedAt: nowTs });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workerProfiles/${uid}`);
  }
}

export async function listPublicWorkerDirectory(): Promise<PublicWorkerCard[]> {
  try {
    const q = query(collection(db, 'workerDirectory'), where('flagged', '==', false));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PublicWorkerCard);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'workerDirectory');
  }
}

export async function createJobDocument(input: {
  contractorId: string;
  contractorName: string;
  skill: SkillId;
  headcount: number;
  area: string;
  city: 'Karachi' | 'Lahore';
  date: string;
  startTime: string;
  durationDays: number;
  offeredWage: number;
  notes: string;
}): Promise<JobDoc> {
  const jobId = makeId('job');
  const nowTs = serverTimestamp();
  const payload = {
    contractorId: input.contractorId,
    contractorName: input.contractorName.slice(0, 100),
    skill: input.skill,
    headcount: Math.max(1, Math.min(50, Math.round(input.headcount))),
    filledCount: 0,
    area: input.area.slice(0, 100),
    city: input.city,
    date: input.date.slice(0, 20),
    startTime: (input.startTime || '08:00').slice(0, 20),
    durationDays: Math.max(1, Math.min(90, Math.round(input.durationDays || 1))),
    offeredWage: Math.max(500, Math.min(30000, Math.round(input.offeredWage))),
    notes: (input.notes || '').slice(0, 500),
    invitedWorkerIds: [] as string[],
    status: 'open' as const,
    createdAt: nowTs,
    updatedAt: nowTs,
  };

  try {
    await setDoc(doc(db, 'jobs', jobId), payload);
    // Increment contractor jobsPosted if profile exists
    const cRef = doc(db, 'contractorProfiles', input.contractorId);
    const cSnap = await getDoc(cRef);
    if (cSnap.exists()) {
      const prev = cSnap.data() as ContractorProfileDoc;
      await updateDoc(cRef, { jobsPosted: (prev.jobsPosted || 0) + 1, updatedAt: serverTimestamp() });
    }
    return { id: jobId, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `jobs/${jobId}`);
  }
}

export async function sendJobOfferToWorker(params: {
  job: JobDoc;
  worker: PublicWorkerCard;
  matchScore: number;
  matchReasonUr: string;
  matchReasonEn: string;
  distanceKm: number;
}): Promise<OfferDoc> {
  // Deterministic offer ID per job+worker prevents duplicate invites (idempotent!)
  const offerId = `offer_${params.job.id}_${params.worker.uid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const offerRef = doc(db, 'offers', offerId);

  try {
    const existing = await getDoc(offerRef);
    if (existing.exists()) {
      return { id: offerId, ...(existing.data() as Omit<OfferDoc, 'id'>) };
    }

    const nowTs = serverTimestamp();
    const payload = {
      jobId: params.job.id,
      workerId: params.worker.uid,
      workerName: params.worker.displayName.slice(0, 100),
      contractorId: params.job.contractorId,
      contractorName: params.job.contractorName.slice(0, 100),
      skill: params.job.skill,
      area: params.job.area,
      city: params.job.city,
      date: params.job.date,
      startTime: params.job.startTime,
      durationDays: params.job.durationDays,
      offeredWage: params.job.offeredWage,
      matchScore: Math.round(params.matchScore),
      matchReasonUr: params.matchReasonUr.slice(0, 300),
      matchReasonEn: params.matchReasonEn.slice(0, 300),
      distanceKm: params.distanceKm,
      isDemoWorker: Boolean(params.worker.isDemo),
      status: 'invited' as const,
      createdAt: nowTs,
      updatedAt: nowTs,
    };

    await setDoc(offerRef, payload);

    // Add worker to job.invitedWorkerIds while keeping status 'open' so Explore stays visible to all workers
    await updateDoc(doc(db, 'jobs', params.job.id), {
      invitedWorkerIds: arrayUnion(params.worker.uid),
      updatedAt: serverTimestamp(),
    });

    // Dispatch in-app + TTS notification to worker
    await createNotification({
      toUid: params.worker.uid,
      fromUid: params.job.contractorId,
      type: 'offer',
      titleUr: 'نئے کام کی پیشکش!',
      titleEn: 'New Job Offer!',
      messageUr: `${params.job.contractorName} کو ${params.job.area} میں ${params.job.date} کو کام کے لیے ${params.job.offeredWage} روپے روزانہ پر مزدور چاہیے۔`,
      messageEn: `${params.job.contractorName} invited you for work in ${params.job.area} on ${params.job.date} at Rs ${params.job.offeredWage}/day.`,
      relatedId: offerId,
    });

    return { id: offerId, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `offers/${offerId}`);
  }
}

export async function updateOfferStatus(offerId: string, status: OfferDoc['status']): Promise<void> {
  try {
    await updateDoc(doc(db, 'offers', offerId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `offers/${offerId}`);
  }
}

export async function persistNegotiationSnapshot(neg: Omit<NegotiationDoc, 'createdAt' | 'updatedAt'>): Promise<void> {
  const ref = doc(db, 'negotiations', neg.id);
  try {
    const snap = await getDoc(ref);
    const sanitizedRounds = neg.rounds.slice(-20);
    if (!snap.exists()) {
      await setDoc(ref, {
        offerId: neg.offerId,
        jobId: neg.jobId,
        workerId: neg.workerId,
        workerName: neg.workerName,
        contractorId: neg.contractorId,
        contractorName: neg.contractorName,
        currentOffer: neg.currentOffer,
        roundCount: neg.roundCount,
        workerAccepted: neg.workerAccepted,
        contractorAccepted: neg.contractorAccepted,
        terms: neg.terms,
        rounds: sanitizedRounds,
        status: neg.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        currentOffer: neg.currentOffer,
        roundCount: neg.roundCount,
        workerAccepted: neg.workerAccepted,
        contractorAccepted: neg.contractorAccepted,
        terms: neg.terms,
        rounds: sanitizedRounds,
        status: neg.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `negotiations/${neg.id}`);
  }
}

/**
 * Atomic & idempotent deal locking transaction:
 * - Deterministic dealId = `deal_${offer.id}` guarantees locking twice NEVER creates duplicates.
 * - Transaction verifies `job.filledCount < job.headcount` before filling the last open slot.
 */
export async function lockDealTransaction(params: {
  offer: OfferDoc;
  finalWage: number;
  terms: DealTerms;
  actorUid: string;
}): Promise<{ deal: DealDoc; alreadyExisted: boolean }> {
  const dealId = `deal_${params.offer.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const dealRef = doc(db, 'deals', dealId);
  const jobRef = doc(db, 'jobs', params.offer.jobId);
  const offerRef = doc(db, 'offers', params.offer.id);

  let alreadyExisted = false;

  try {
    await runTransaction(db, async (tx) => {
      const existingDeal = await tx.get(dealRef);
      if (existingDeal.exists()) {
        alreadyExisted = true;
        return;
      }

      const jobSnap = await tx.get(jobRef);
      if (!jobSnap.exists()) {
        throw new Error('Job no longer exists');
      }
      const jobData = jobSnap.data() as JobDoc;
      if (jobData.status === 'cancelled') {
        throw new Error('Job was cancelled');
      }
      if ((jobData.filledCount || 0) >= jobData.headcount) {
        throw new Error('All slots for this job are already filled');
      }

      const nextFilled = (jobData.filledCount || 0) + 1;
      const nextStatus = nextFilled >= jobData.headcount ? 'filled' : 'partially_filled';

      tx.set(dealRef, {
        jobId: params.offer.jobId,
        offerId: params.offer.id,
        workerId: params.offer.workerId,
        workerName: params.offer.workerName,
        contractorId: params.offer.contractorId,
        contractorName: params.offer.contractorName,
        skill: params.offer.skill,
        area: params.offer.area,
        city: params.offer.city,
        date: params.offer.date,
        startTime: params.terms.startTime || params.offer.startTime,
        durationDays: params.offer.durationDays,
        finalWage: Math.round(params.finalWage),
        terms: {
          startTime: params.terms.startTime || params.offer.startTime,
          mealIncluded: Boolean(params.terms.mealIncluded),
          transportIncluded: Boolean(params.terms.transportIncluded),
          notes: (params.terms.notes || '').slice(0, 200),
        },
        status: 'confirmed',
        lockedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(jobRef, {
        filledCount: nextFilled,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      tx.update(offerRef, {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
    });

    if (!alreadyExisted) {
      const summaryUr = `ڈیل پکی ہو گئی! ${params.offer.workerName} اور ${params.offer.contractorName} کے درمیان ${params.finalWage} روپے روزانہ پر اتفاق (${params.offer.area}، ${params.offer.date})۔`;
      const summaryEn = `Deal confirmed! Rs ${params.finalWage}/day agreed between ${params.offer.workerName} and ${params.offer.contractorName} (${params.offer.area}, ${params.offer.date}).`;

      await Promise.all([
        createNotification({
          toUid: params.offer.workerId,
          fromUid: params.actorUid,
          type: 'deal_confirmed',
          titleUr: 'ڈیل پکی ہو گئی!',
          titleEn: 'Deal Confirmed!',
          messageUr: summaryUr,
          messageEn: summaryEn,
          relatedId: dealId,
        }),
        createNotification({
          toUid: params.offer.contractorId,
          fromUid: params.actorUid,
          type: 'deal_confirmed',
          titleUr: 'ڈیل پکی ہو گئی!',
          titleEn: 'Deal Confirmed!',
          messageUr: summaryUr,
          messageEn: summaryEn,
          relatedId: dealId,
        }),
      ]);
    }

    return {
      alreadyExisted,
      deal: {
        id: dealId,
        jobId: params.offer.jobId,
        offerId: params.offer.id,
        workerId: params.offer.workerId,
        workerName: params.offer.workerName,
        contractorId: params.offer.contractorId,
        contractorName: params.offer.contractorName,
        skill: params.offer.skill,
        area: params.offer.area,
        city: params.offer.city,
        date: params.offer.date,
        startTime: params.terms.startTime || params.offer.startTime,
        durationDays: params.offer.durationDays,
        finalWage: Math.round(params.finalWage),
        terms: params.terms,
        status: 'confirmed',
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `deals/${dealId}`);
  }
}

export async function updateJobStatus(jobId: string, status: JobDoc['status']): Promise<void> {
  try {
    await updateDoc(doc(db, 'jobs', jobId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `jobs/${jobId}`);
  }
}

export async function updateDealStatus(dealId: string, status: DealDoc['status']): Promise<void> {
  try {
    await updateDoc(doc(db, 'deals', dealId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `deals/${dealId}`);
  }
}

export async function saveImmutableRating(params: {
  dealId: string;
  fromUid: string;
  toUid: string;
  fromRole: 'worker' | 'contractor';
  stars: number;
  comment: string;
  sentiment: RatingDoc['sentiment'];
  flaggedLanguage: boolean;
  newStats: {
    avgRating: number;
    ratingCount: number;
    jobsCompleted: number;
    completionRate: number;
    noShows: number;
  };
}): Promise<void> {
  // Deterministic rating ID per deal + rater ensures 1 immutable rating per side
  const ratingId = `rate_${params.dealId}_${params.fromUid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  try {
    await setDoc(doc(db, 'ratings', ratingId), {
      dealId: params.dealId,
      fromUid: params.fromUid,
      toUid: params.toUid,
      fromRole: params.fromRole,
      stars: params.stars,
      comment: params.comment.slice(0, 500),
      sentiment: params.sentiment,
      flaggedLanguage: params.flaggedLanguage,
      createdAt: serverTimestamp(),
    });

    // Update target public stats in Firestore if document exists
    if (params.fromRole === 'contractor') {
      const wDirRef = doc(db, 'workerDirectory', params.toUid);
      const snap = await getDoc(wDirRef);
      if (snap.exists()) {
        await updateDoc(wDirRef, {
          avgRating: params.newStats.avgRating,
          ratingCount: params.newStats.ratingCount,
          jobsCompleted: params.newStats.jobsCompleted,
          completionRate: params.newStats.completionRate,
          noShows: params.newStats.noShows,
          lastDealId: params.dealId,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      const cRef = doc(db, 'contractorProfiles', params.toUid);
      const snap = await getDoc(cRef);
      if (snap.exists()) {
        await updateDoc(cRef, {
          avgRating: params.newStats.avgRating,
          ratingCount: params.newStats.ratingCount,
          lastDealId: params.dealId,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ratings/${ratingId}`);
  }
}

export async function saveDisputeRecord(params: {
  deal: DealDoc;
  filedByUid: string;
  statements: DisputeStatement[];
  summary: string;
  resolution: string;
  status: DisputeDoc['status'];
}): Promise<string> {
  const disputeId = `dispute_${params.deal.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const ref = doc(db, 'disputes', disputeId);
  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        dealId: params.deal.id,
        workerId: params.deal.workerId,
        contractorId: params.deal.contractorId,
        filedByUid: params.filedByUid,
        statements: params.statements.slice(0, 10),
        summary: params.summary.slice(0, 1000),
        resolution: params.resolution.slice(0, 1000),
        status: params.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        statements: params.statements.slice(0, 10),
        summary: params.summary.slice(0, 1000),
        resolution: params.resolution.slice(0, 1000),
        status: params.status,
        updatedAt: serverTimestamp(),
      });
    }
    await updateDealStatus(params.deal.id, 'disputed');
    return disputeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `disputes/${disputeId}`);
  }
}

export async function createNotification(params: {
  toUid: string;
  fromUid: string;
  type: NotificationType;
  titleUr: string;
  titleEn: string;
  messageUr: string;
  messageEn: string;
  relatedId: string;
}): Promise<void> {
  const id = makeId('notif');
  try {
    await setDoc(doc(db, 'notifications', id), {
      toUid: params.toUid,
      fromUid: params.fromUid,
      type: params.type,
      titleUr: params.titleUr.slice(0, 150),
      titleEn: params.titleEn.slice(0, 150),
      messageUr: params.messageUr.slice(0, 500),
      messageEn: params.messageEn.slice(0, 500),
      relatedId: params.relatedId.slice(0, 128),
      read: false,
      ttsSpoken: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationRead(notificationId: string, ttsSpoken = true): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
      ttsSpoken,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

// =====================================================
// LIVE JOB MARKETPLACE FIRESTORE HELPERS
// =====================================================

export interface PublishMarketplaceListingInput {
  existingJobId?: string;
  contractorId: string;
  contractorName: string;
  contractorRating?: number;
  contractorJobsCompleted?: number;
  title: string;
  description: string;
  skills: SkillId[];
  otherSkill?: string;
  headcount: number;
  durationValue: number;
  durationUnit: DurationUnit;
  startDate: string;
  startTime: string;
  area: string;
  city: 'Karachi' | 'Lahore';
  landmark?: string;
  wageType: WageType;
  wageMin: number;
  wageMax: number;
  extras: JobExtras;
  urgency: JobUrgency;
  status: JobStatus;
  riskFlag?: 'none' | 'low' | 'medium' | 'high';
  riskReason?: string;
  images?: CompressedImageResult[];
  existingImageCount?: number;
  existingCoverThumb?: string;
}

export async function saveMarketplaceListing(input: PublishMarketplaceListingInput): Promise<JobDoc> {
  const isEdit = Boolean(input.existingJobId);
  const jobId = input.existingJobId || makeId('job');
  const nowTs = serverTimestamp();

  const primarySkill: SkillId = input.skills?.[0] || 'helper';
  const safeSkills: SkillId[] = (input.skills && input.skills.length > 0 ? input.skills : [primarySkill]).slice(0, 8);
  const safeDurationVal = Number.isFinite(input.durationValue) ? Math.max(1, Math.min(90, Math.round(input.durationValue))) : 1;
  const durationDays = computeDurationDays(safeDurationVal, input.durationUnit || 'day');
  const rawWageMin = Number.isFinite(input.wageMin) && input.wageMin > 0 ? input.wageMin : 1500;
  const rawWageMax = Number.isFinite(input.wageMax) && input.wageMax > 0 ? input.wageMax : rawWageMin;
  const wageMin = Math.max(1, Math.min(500000, Math.round(rawWageMin)));
  const wageMax = Math.max(wageMin, Math.min(500000, Math.round(rawWageMax)));
  const offeredWage = Math.max(1, Math.min(500000, Math.round((wageMin + wageMax) / 2)));
  const safeStartDate = (input.startDate || new Date().toISOString().slice(0, 10)).slice(0, 20);
  const safeStartTime = (input.startTime || '08:00').slice(0, 20);
  const expiresAt = computeListingExpiryIso(input.urgency || 'standard', safeStartDate, safeStartTime);

  const newImages = input.images || [];
  const imageCount = newImages.length > 0 ? Math.min(4, newImages.length) : Math.max(0, Math.min(4, input.existingImageCount || 0));
  const coverThumb =
    newImages[0]?.thumbDataUrl?.slice(0, 58000) ||
    (input.existingCoverThumb ? input.existingCoverThumb.slice(0, 58000) : '');

  const safeTitle = (input.title || '').trim().slice(0, 140) || 'Work Listing';
  const safeArea = (input.area || '').trim().slice(0, 100) || input.city;
  const safeContractorName = (input.contractorName || '').trim().slice(0, 100) || 'Contractor';
  const safeHeadcount = Number.isFinite(input.headcount) ? Math.max(1, Math.min(50, Math.round(input.headcount))) : 1;

  const baseFields = {
    title: safeTitle,
    description: (input.description || '').trim().slice(0, 1000),
    skill: primarySkill,
    skills: safeSkills,
    otherSkill: (input.otherSkill || '').trim().slice(0, 80),
    headcount: safeHeadcount,
    area: safeArea,
    city: input.city === 'Lahore' ? ('Lahore' as const) : ('Karachi' as const),
    landmark: (input.landmark || '').trim().slice(0, 140),
    date: safeStartDate,
    startDate: safeStartDate,
    startTime: safeStartTime,
    durationDays,
    durationValue: safeDurationVal,
    durationUnit: input.durationUnit || 'day',
    offeredWage,
    wageType: input.wageType || 'daily',
    wageMin,
    wageMax,
    extras: {
      meals: Boolean(input.extras?.meals),
      transport: Boolean(input.extras?.transport),
      tools: Boolean(input.extras?.tools),
      accommodation: Boolean(input.extras?.accommodation),
    },
    urgency: input.urgency || 'standard',
    imageCount,
    coverThumb,
    expiresAt,
    notes: (input.description || '').trim().slice(0, 1000),
    status: input.status,
    riskFlag: input.riskFlag || 'none',
    riskReason: (input.riskReason || '').slice(0, 300),
    updatedAt: nowTs,
  };

  try {
    if (!isEdit) {
      const fullPayload = {
        contractorId: input.contractorId,
        contractorName: safeContractorName,
        contractorRating: Math.max(0, Math.min(5, Number(input.contractorRating) || 0)),
        contractorJobsCompleted: Math.max(0, Math.round(Number(input.contractorJobsCompleted) || 0)),
        contractorVerified: (Number(input.contractorJobsCompleted) || 0) >= 3,
        filledCount: 0,
        invitedWorkerIds: [] as string[],
        viewsCount: 0,
        interestedCount: 0,
        ...baseFields,
        createdAt: nowTs,
      };
      await setDoc(doc(db, 'jobs', jobId), fullPayload);

      // Increment contractor's jobsPosted counter non-fatally so publish never fails on profile metadata
      if (input.status === 'open') {
        try {
          const cRef = doc(db, 'contractorProfiles', input.contractorId);
          const cSnap = await getDoc(cRef);
          if (cSnap.exists()) {
            const prev = cSnap.data() as ContractorProfileDoc;
            await updateDoc(cRef, { jobsPosted: (prev.jobsPosted || 0) + 1, updatedAt: serverTimestamp() });
          }
        } catch (profileErr) {
          console.warn('Non-fatal contractor jobsPosted increment error:', profileErr);
        }
      }
    } else {
      await updateDoc(doc(db, 'jobs', jobId), {
        ...baseFields,
        editedAt: new Date().toISOString(),
      });
    }

    // Upload newly selected compressed images to jobs/{jobId}/images subcollection
    if (newImages.length > 0) {
      await Promise.all(
        newImages.slice(0, 4).map((img, idx) =>
          setDoc(doc(db, 'jobs', jobId, 'images', `img_${idx}`), {
            jobId,
            contractorId: input.contractorId,
            index: idx,
            dataUrl: img.dataUrl.slice(0, 375000),
            mimeType: img.mimeType.slice(0, 40),
            createdAt: serverTimestamp(),
          })
        )
      );
    }

    return {
      id: jobId,
      contractorId: input.contractorId,
      contractorName: input.contractorName,
      contractorRating: input.contractorRating,
      contractorJobsCompleted: input.contractorJobsCompleted,
      contractorVerified: (input.contractorJobsCompleted || 0) >= 3,
      filledCount: 0,
      invitedWorkerIds: [],
      viewsCount: 0,
      interestedCount: 0,
      ...baseFields,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `jobs/${jobId}`);
  }
}

export async function loadJobImages(jobId: string): Promise<JobImageDoc[]> {
  try {
    const q = query(collection(db, 'jobs', jobId, 'images'), where('jobId', '==', jobId));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<JobImageDoc, 'id'>) }))
      .sort((a, b) => a.index - b.index);
  } catch (err) {
    console.warn('Could not load job images:', err);
    return [];
  }
}

export async function incrementJobViewCount(job: JobDoc): Promise<void> {
  if (job.isDemo || !['open', 'matching', 'partially_filled'].includes(job.status)) return;
  try {
    await updateDoc(doc(db, 'jobs', job.id), {
      viewsCount: (job.viewsCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical analytics increment; ignore offline/permission hiccups
  }
}

export async function toggleSavedJobBookmark(
  workerId: string,
  jobId: string,
  currentlySaved: boolean
): Promise<boolean> {
  const docId = `${jobId}_${workerId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const ref = doc(db, 'savedJobs', docId);
  try {
    if (currentlySaved) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      workerId,
      jobId,
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, currentlySaved ? OperationType.DELETE : OperationType.CREATE, `savedJobs/${docId}`);
  }
}

export function makeConversationId(jobId: string, workerId: string, contractorId: string): string {
  return `conv_${jobId}_${workerId}_${contractorId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export async function getOrCreateMarketplaceConversation(params: {
  job: JobDoc;
  workerId: string;
  workerName: string;
  initialMessage?: string;
  customWageSummary?: string;
  initiatedBy?: 'worker' | 'contractor';
}): Promise<ConversationDoc> {
  const convId = makeConversationId(params.job.id, params.workerId, params.job.contractorId);
  const ref = doc(db, 'conversations', convId);
  try {
    const existing = await getDoc(ref).catch(() => null);
    if (existing && existing.exists()) {
      return { id: convId, ...(existing.data() as Omit<ConversationDoc, 'id'>) };
    }
    const nowTs = serverTimestamp();
    const safeWorkerName = (params.workerName || '').trim().slice(0, 100) || 'Worker';
    const safeContractorName = (params.job.contractorName || '').trim().slice(0, 100) || 'Contractor';
    const safeJobTitle =
      (params.job.title || `${params.job.skill} in ${params.job.area}`).trim().slice(0, 140) || 'Work Listing';
    const wageSummary =
      (params.customWageSummary || formatWageRange(params.job, 'en')).trim().slice(0, 100) || 'Negotiable';
    const recipientIsWorker = params.initiatedBy === 'contractor';
    const payload = {
      jobId: params.job.id,
      jobTitle: safeJobTitle,
      jobWageSummary: wageSummary,
      jobStatus: params.job.status,
      participants: [params.workerId, params.job.contractorId],
      workerId: params.workerId,
      workerName: safeWorkerName,
      contractorId: params.job.contractorId,
      contractorName: safeContractorName,
      lastMessage: (params.initialMessage || 'Conversation started').trim().slice(0, 500) || 'Conversation started',
      lastMessageAt: nowTs,
      unreadCounts: {
        [params.workerId]: recipientIsWorker && params.initialMessage ? 1 : 0,
        [params.job.contractorId]: !recipientIsWorker && params.initialMessage ? 1 : 0,
      },
      status: 'active' as const,
      messageCount: 0,
      createdAt: nowTs,
      updatedAt: nowTs,
    };
    await setDoc(ref, payload);
    return { id: convId, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function sendConversationMessage(params: {
  conversation: ConversationDoc;
  senderId: string;
  senderRole: 'worker' | 'contractor' | 'system';
  text: string;
  type?: 'text' | 'system';
  masked?: boolean;
  flagged?: boolean;
  recipientUid?: string;
  senderName?: string;
}): Promise<MessageDoc> {
  const msgId = makeId('msg');
  const nowTs = serverTimestamp();
  const cleanText = params.text.trim().slice(0, 500);
  const msgPayload = {
    conversationId: params.conversation.id,
    participants: params.conversation.participants,
    senderId: params.senderId,
    senderRole: params.senderRole,
    text: cleanText,
    type: params.type || 'text',
    masked: Boolean(params.masked),
    flagged: Boolean(params.flagged),
    readBy: params.senderRole === 'system' ? params.conversation.participants : [params.senderId],
    createdAt: nowTs,
  };

  try {
    await setDoc(doc(db, 'conversations', params.conversation.id, 'messages', msgId), msgPayload);

    const otherUid =
      params.recipientUid ||
      params.conversation.participants.find((uid) => uid !== params.senderId) ||
      params.conversation.contractorId;
    const prevUnread = params.conversation.unreadCounts || {};
    const nextUnread = {
      ...prevUnread,
      [params.senderId]: 0,
      [otherUid]: (prevUnread[otherUid] || 0) + (params.type === 'system' ? 0 : 1),
    };

    await updateDoc(doc(db, 'conversations', params.conversation.id), {
      lastMessage: cleanText,
      lastMessageAt: nowTs,
      unreadCounts: nextUnread,
      messageCount: (params.conversation.messageCount || 0) + (params.type === 'system' ? 0 : 1),
      updatedAt: nowTs,
    });

    if (params.type !== 'system' && otherUid && otherUid !== params.senderId) {
      await createNotification({
        toUid: otherUid,
        fromUid: params.senderId,
        type: 'message',
        titleUr: `${params.senderName || 'نیا پیغام'} کا پیغام`,
        titleEn: `Message from ${params.senderName || 'User'}`,
        messageUr: cleanText.slice(0, 180),
        messageEn: cleanText.slice(0, 180),
        relatedId: params.conversation.id,
      }).catch(() => {});
    }

    return { id: msgId, ...msgPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${params.conversation.id}/messages/${msgId}`);
  }
}

export async function markConversationMessagesRead(
  conversation: ConversationDoc,
  readerUid: string,
  messages: MessageDoc[]
): Promise<void> {
  try {
    if ((conversation.unreadCounts?.[readerUid] || 0) > 0) {
      await updateDoc(doc(db, 'conversations', conversation.id), {
        unreadCounts: {
          ...(conversation.unreadCounts || {}),
          [readerUid]: 0,
        },
        updatedAt: serverTimestamp(),
      });
    }
    const unreadMsgs = messages
      .filter((m) => m.senderId !== readerUid && !(m.readBy || []).includes(readerUid))
      .slice(-15);
    await Promise.all(
      unreadMsgs.map((m) =>
        updateDoc(doc(db, 'conversations', conversation.id, 'messages', m.id), {
          readBy: arrayUnion(readerUid),
        }).catch(() => {})
      )
    );
  } catch {
    // Non-critical read receipt update
  }
}

export async function sharePhoneInConversation(params: {
  conversation: ConversationDoc;
  role: 'worker' | 'contractor';
  uid: string;
  name: string;
  phone: string;
}): Promise<void> {
  const nextShared = {
    ...(params.conversation.sharedPhones || {}),
    [params.role]: params.phone.slice(0, 20),
  };
  await updateDoc(doc(db, 'conversations', params.conversation.id), {
    sharedPhones: nextShared,
    updatedAt: serverTimestamp(),
  });
  await sendConversationMessage({
    conversation: { ...params.conversation, sharedPhones: nextShared },
    senderId: params.uid,
    senderRole: 'system',
    type: 'system',
    text: `${params.name} shared phone number: ${params.phone}`,
  });
}

export async function blockConversationByUser(conversationId: string, uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      status: 'blocked',
      blockedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export async function applyToMarketplaceJob(params: {
  job: JobDoc;
  worker: WorkerProfileDoc;
  message: string;
  matchScore: number;
  matchReasonUr: string;
  matchReasonEn: string;
  distanceKm: number;
}): Promise<{ application: ApplicationDoc; conversation: ConversationDoc }> {
  const appId = `${params.job.id}_${params.worker.uid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const conv = await getOrCreateMarketplaceConversation({
    job: params.job,
    workerId: params.worker.uid,
    workerName: params.worker.displayName,
    initialMessage: params.message || `${params.worker.displayName} is interested in this job`,
  });

  const nowTs = serverTimestamp();
  const safeWorkerName = (params.worker.displayName || '').trim().slice(0, 100) || 'Worker';
  const safeContractorName = (params.job.contractorName || '').trim().slice(0, 100) || 'Contractor';
  const safeJobTitle =
    (params.job.title || `${params.job.skill} in ${params.job.area}`).trim().slice(0, 140) || 'Work Listing';
  const safeWorkerSkills = (params.worker.skills?.length ? params.worker.skills : [params.job.skill]).slice(0, 8);
  const safeWorkerCity: 'Karachi' | 'Lahore' = params.worker.city === 'Lahore' ? 'Lahore' : 'Karachi';

  const payload = {
    jobId: params.job.id,
    jobTitle: safeJobTitle,
    workerId: params.worker.uid,
    workerName: safeWorkerName,
    workerSkills: safeWorkerSkills,
    workerArea: (params.worker.area || '').trim().slice(0, 100),
    workerCity: safeWorkerCity,
    workerRating: Math.max(0, Math.min(5, Number(params.worker.avgRating) || 0)),
    workerJobsCompleted: Math.max(0, Math.round(Number(params.worker.jobsCompleted) || 0)),
    contractorId: params.job.contractorId,
    contractorName: safeContractorName,
    message: (params.message || '').trim().slice(0, 500),
    status: 'interested' as const,
    matchScore: Math.max(0, Math.min(100, Math.round(params.matchScore))),
    matchReasonUr: (params.matchReasonUr || '').slice(0, 300),
    matchReasonEn: (params.matchReasonEn || '').slice(0, 300),
    distanceKm: Math.max(0, Math.min(2000, Number(params.distanceKm) || 0)),
    conversationId: conv.id,
    createdAt: nowTs,
    updatedAt: nowTs,
  };

  try {
    await setDoc(doc(db, 'applications', appId), payload);

    // Increment interestedCount on the live job doc
    if (!params.job.isDemo && ['open', 'matching', 'partially_filled'].includes(params.job.status)) {
      await updateDoc(doc(db, 'jobs', params.job.id), {
        interestedCount: (params.job.interestedCount || 0) + 1,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    // Post system message + optional note inside conversation
    await sendConversationMessage({
      conversation: conv,
      senderId: params.worker.uid,
      senderRole: 'system',
      type: 'system',
      text: `${params.worker.displayName} ne is kaam mein dilchaspi zahir ki (Interested).`,
    }).catch(() => {});

    if (params.message.trim()) {
      await sendConversationMessage({
        conversation: conv,
        senderId: params.worker.uid,
        senderRole: 'worker',
        type: 'text',
        text: params.message.trim(),
        senderName: params.worker.displayName,
        recipientUid: params.job.contractorId,
      }).catch(() => {});
    }

    // Notify contractor
    await createNotification({
      toUid: params.job.contractorId,
      fromUid: params.worker.uid,
      type: 'applicant',
      titleUr: 'نئے مزدور نے دلچسپی ظاہر کی!',
      titleEn: 'New Worker Interested!',
      messageUr: `${params.worker.displayName} (${params.worker.area}) آپ کے کام "${payload.jobTitle}" کے لیے دستیاب ہیں۔`,
      messageEn: `${params.worker.displayName} (${params.worker.area}) expressed interest in "${payload.jobTitle}".`,
      relatedId: params.job.id,
    }).catch(() => {});

    return { application: { id: appId, ...payload }, conversation: conv };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `applications/${appId}`);
  }
}

export async function withdrawJobApplication(application: ApplicationDoc, job?: JobDoc): Promise<void> {
  try {
    await updateDoc(doc(db, 'applications', application.id), {
      status: 'withdrawn',
      updatedAt: serverTimestamp(),
    });
    if (job && !job.isDemo && ['open', 'matching', 'partially_filled'].includes(job.status) && (job.interestedCount || 0) > 0) {
      await updateDoc(doc(db, 'jobs', job.id), {
        interestedCount: Math.max(0, (job.interestedCount || 0) - 1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `applications/${application.id}`);
  }
}

export async function updateApplicationStatusByContractor(
  applicationId: string,
  status: ApplicationStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'applications', applicationId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `applications/${applicationId}`);
  }
}

export async function notifyApplicantsAboutListingUpdate(
  job: JobDoc,
  contractorUid: string,
  kind: 'edited' | 'filled'
): Promise<void> {
  try {
    const q = query(
      collection(db, 'applications'),
      where('jobId', '==', job.id),
      where('contractorId', '==', contractorUid)
    );
    const snap = await getDocs(q);
    const activeApps = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ApplicationDoc, 'id'>) }))
      .filter((a) => a.status !== 'withdrawn' && a.status !== 'declined' && a.status !== 'hired');

    await Promise.all(
      activeApps.map((app) =>
        createNotification({
          toUid: app.workerId,
          fromUid: contractorUid,
          type: kind === 'filled' ? 'listing_filled' : 'job_updated',
          titleUr: kind === 'filled' ? 'یہ کام مکمل ہو گیا' : 'کام کی تفصیلات تبدیل ہو گئیں',
          titleEn: kind === 'filled' ? 'Job Filled' : 'Listing Updated',
          messageUr:
            kind === 'filled'
              ? `"${job.title || job.area}" کے لیے مزدور پورے ہو گئے ہیں۔ نئے کام Explore میں دیکھیں۔`
              : `"${job.title || job.area}" کی اجرت یا تاریخ اپ ڈیٹ کر دی گئی ہے۔`,
          messageEn:
            kind === 'filled'
              ? `All slots for "${job.title || job.area}" have been filled. Check Explore for more jobs.`
              : `Pay or start date was updated on "${job.title || job.area}".`,
          relatedId: job.id,
        }).catch(() => {})
      )
    );
  } catch {
    // Non-critical bulk notification
  }
}

export async function fileSafetyReportDoc(params: {
  reporterId: string;
  targetType: 'job' | 'user' | 'conversation';
  targetId: string;
  reason: string;
  details?: string;
}): Promise<string> {
  const reportId = makeId('rep');
  try {
    await setDoc(doc(db, 'reports', reportId), {
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetId: params.targetId.slice(0, 128),
      reason: params.reason.slice(0, 200),
      details: (params.details || '').slice(0, 500),
      status: 'open',
      createdAt: serverTimestamp(),
    });
    return reportId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
  }
}

