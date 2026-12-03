import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Copy,
  Edit3,
  Eye,
  Home,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  Send,
  SplitSquareHorizontal,
  Star,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext.tsx';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { apiFetch } from '../lib/api.ts';
import {
  createJobDocument,
  getOrCreateMarketplaceConversation,
  listPublicWorkerDirectory,
  loadContractorPrivateLocation,
  normalizeJobDoc,
  notifyApplicantsAboutListingUpdate,
  saveContractorProfileWithPrivacy,
  sendConversationMessage,
  sendJobOfferToWorker,
  updateApplicationStatusByContractor,
  updateDealStatus,
  updateJobStatus,
} from '../lib/firestoreData.ts';
import { speakText } from '../lib/voice.ts';
import {
  getLocalizedCityName,
  getProvinceLabel,
  getSkillLabel,
  normalizeCityValue,
  PROVINCES,
  type ProvinceId,
  type SkillId,
} from '../../shared/taxonomy.ts';
import { t } from '../../shared/i18n.ts';
import { formatWageRange, isListingExpired } from '../../shared/marketplace.ts';
import type {
  AddressParts,
  ApplicationDoc,
  ConversationDoc,
  CustomCityInfo,
  CustomSkillEntry,
  DealDoc,
  GeoCoords,
  JobDoc,
  MatchCandidateResult,
  OfferDoc,
  PublicWorkerCard,
} from '../../shared/types.ts';
import { SpeakButton } from './SpeakButton.tsx';
import { NegotiationView } from './NegotiationView.tsx';
import { RatingDisputeModal } from './RatingDisputeModal.tsx';
import { CreateListingWizard } from './marketplace/CreateListingWizard.tsx';
import { ApplicantsView } from './marketplace/ApplicantsView.tsx';
import { MessagingCenter } from './marketplace/MessagingCenter.tsx';
import {
  AppBrandIcon,
  AvatarInitials,
  BottomSheet,
  EmptyState,
  formatWage,
  Soundbars,
  StatusChip,
  ToastBanner,
  triggerHaptic,
} from './ui/DesignSystem.tsx';
import { VoiceInput, VoiceTextarea } from './ui/VoiceField.tsx';
import { CityPickerField, type CitySelectionValue } from './ui/CityPicker.tsx';
import { SkillBadgeList, SkillPicker } from './ui/SkillPicker.tsx';
import { AddressField, type AddressFieldValue } from './ui/AddressField.tsx';

type ContractorTab =
  | 'home'
  | 'post_job'
  | 'create_listing'
  | 'matches'
  | 'negotiation'
  | 'jobs'
  | 'job_detail'
  | 'listing_applicants'
  | 'messages'
  | 'workers'
  | 'history';

type ListingsFilterTab = 'active' | 'filled' | 'drafts' | 'closed';

interface JobDraft {
  skill?: SkillId;
  customSkills?: CustomSkillEntry[];
  headcount?: number;
  city?: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  address?: string;
  addressParts?: AddressParts;
  localityHint?: string;
  coords?: GeoCoords | null;
  showFullAddressPublic?: boolean;
  date?: string;
  startTime?: string;
  durationDays?: number;
  offeredWage?: number;
  notes?: string;
}

interface ContractorPortalProps {
  onLaunchDemoSplit?: (offer: OfferDoc, maxBudget: number) => void;
}

/** Segmented headcount progress bar in Ocean Blue & Mint */
const SegmentedFillBar: React.FC<{ filled: number; total: number }> = ({ filled, total }) => {
  const count = Math.max(1, Math.min(10, total || 1));
  const filledCount = Math.min(count, Math.max(0, filled || 0));
  return (
    <div className="flex items-center gap-1.5" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className={`h-2 flex-1 rounded-full transition-colors ${
            i < filledCount
              ? filledCount >= count
                ? 'bg-[#5DF9C0]'
                : 'bg-[#3B1EFF]'
              : 'bg-[#292D3A]/10'
          }`}
        />
      ))}
    </div>
  );
};

export const ContractorPortal: React.FC<ContractorPortalProps> = ({ onLaunchDemoSplit }) => {
  const { userDoc, contractorProfile, language } = useAuth();
  const uid = userDoc!.uid;
  const defaultCityNorm = normalizeCityValue(
    contractorProfile?.city || 'Karachi',
    contractorProfile?.province,
    contractorProfile?.customCity
  );
  const defaultCity = defaultCityNorm.city;
  const defaultProvince = contractorProfile?.province || defaultCityNorm.province;

  const [tab, setTab] = useState<ContractorTab>('home');
  const [listingsSubTab, setListingsSubTab] = useState<ListingsFilterTab>('active');
  const [jobs, setJobs] = useState<JobDoc[]>([]);
  const [offers, setOffers] = useState<OfferDoc[]>([]);
  const [deals, setDeals] = useState<DealDoc[]>([]);
  const [applications, setApplications] = useState<ApplicationDoc[]>([]);
  const [conversations, setConversations] = useState<ConversationDoc[]>([]);
  const [allWorkers, setAllWorkers] = useState<PublicWorkerCard[]>([]);

  const [selectedJob, setSelectedJob] = useState<JobDoc | null>(null);
  const [editingJob, setEditingJob] = useState<JobDoc | null>(null);
  const [duplicateJob, setDuplicateJob] = useState<JobDoc | null>(null);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [matches, setMatches] = useState<MatchCandidateResult[]>([]);
  const [matchNoteUr, setMatchNoteUr] = useState('');
  const [matchNoteEn, setMatchNoteEn] = useState('');
  const [matchingBusy, setMatchingBusy] = useState(false);

  const [activeOffer, setActiveOffer] = useState<OfferDoc | null>(null);
  const [modalState, setModalState] = useState<{ mode: 'rating' | 'dispute'; deal: DealDoc } | null>(null);

  // Contractor profile editor modal state
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [profileBizName, setProfileBizName] = useState(contractorProfile?.businessName || '');
  const [profileCityVal, setProfileCityVal] = useState<CitySelectionValue>({
    city: defaultCity,
    cityId: contractorProfile?.cityId || defaultCityNorm.cityId,
    province: defaultProvince,
    customCity: contractorProfile?.customCity ?? defaultCityNorm.customCity,
  });
  const [profileAddrVal, setProfileAddrVal] = useState<AddressFieldValue>({
    address: contractorProfile?.address || '',
    addressParts: contractorProfile?.addressParts,
    localityHint: contractorProfile?.localityHint || '',
    coords: null,
  });
  const [profileShowFullAddress, setProfileShowFullAddress] = useState<boolean>(
    Boolean(contractorProfile?.showFullAddress)
  );
  const [profileCustomSkills, setProfileCustomSkills] = useState<CustomSkillEntry[]>(
    contractorProfile?.customSkills || []
  );
  const [profileCoreSkill, setProfileCoreSkill] = useState<SkillId[]>(['mason']);
  const [savingContractorProfile, setSavingContractorProfile] = useState(false);

  // Quick Job Post state
  const tomorrowIso = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const [jobDraft, setJobDraft] = useState<JobDraft>({
    skill: 'mason',
    customSkills: [],
    city: defaultCity,
    cityId: contractorProfile?.cityId || defaultCityNorm.cityId,
    province: defaultProvince,
    customCity: contractorProfile?.customCity ?? defaultCityNorm.customCity,
    address: '',
    localityHint: '',
    showFullAddressPublic: false,
    date: tomorrowIso,
    startTime: '08:00',
    durationDays: 1,
    headcount: 1,
    offeredWage: 3200,
    notes: '',
  });
  const [intakeBusy, setIntakeBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  // Workers directory filter + direct DM / proposal / offer modal state
  const [workerSearch, setWorkerSearch] = useState('');
  const [workerFilterCity, setWorkerFilterCity] = useState<CitySelectionValue>({ city: '' });
  const [workerFilterProvince, setWorkerFilterProvince] = useState<'' | ProvinceId>('');
  const [onlyAvailableWorkers, setOnlyAvailableWorkers] = useState(false);
  const [directTarget, setDirectTarget] = useState<{
    worker: PublicWorkerCard;
    mode: 'dm' | 'offer';
  } | null>(null);
  const [directJobChoice, setDirectJobChoice] = useState<string>('custom');
  const [directSkill, setDirectSkill] = useState<SkillId>('mason');
  const [directCustomSkills, setDirectCustomSkills] = useState<CustomSkillEntry[]>([]);
  const [directCityVal, setDirectCityVal] = useState<CitySelectionValue>({
    city: defaultCity,
    cityId: defaultCityNorm.cityId,
    province: defaultProvince,
  });
  const [directAddrVal, setDirectAddrVal] = useState<AddressFieldValue>({
    address: '',
    localityHint: '',
    coords: null,
  });
  const [directWage, setDirectWage] = useState<number>(3200);
  const [directDate, setDirectDate] = useState<string>(tomorrowIso);
  const [directMessage, setDirectMessage] = useState<string>('');
  const [directBusy, setDirectBusy] = useState(false);

  // Live Firestore subscriptions
  useEffect(() => {
    const qJobs = query(collection(db, 'jobs'), where('contractorId', '==', uid));
    const unsubJobs = onSnapshot(
      qJobs,
      (snap) => {
        const list = snap.docs.map((d) =>
          normalizeJobDoc({ id: d.id, ...(d.data() as Omit<JobDoc, 'id'>) })
        );
        setJobs(list);
        if (selectedJob) {
          const updated = list.find((j) => j.id === selectedJob.id);
          if (updated) setSelectedJob(updated);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'jobs')
    );

    const qOffers = query(collection(db, 'offers'), where('contractorId', '==', uid));
    const unsubOffers = onSnapshot(
      qOffers,
      (snap) => {
        setOffers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OfferDoc, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'offers')
    );

    const qDeals = query(collection(db, 'deals'), where('contractorId', '==', uid));
    const unsubDeals = onSnapshot(
      qDeals,
      (snap) => {
        setDeals(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DealDoc, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'deals')
    );

    const qApps = query(collection(db, 'applications'), where('contractorId', '==', uid));
    const unsubApps = onSnapshot(
      qApps,
      (snap) => {
        setApplications(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ApplicationDoc, 'id'>) })));
      },
      () => {}
    );

    const qConvs = query(collection(db, 'conversations'), where('participants', 'array-contains', uid));
    const unsubConvs = onSnapshot(
      qConvs,
      (snap) => {
        setConversations(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConversationDoc, 'id'>) })));
      },
      () => {}
    );

    return () => {
      unsubJobs();
      unsubOffers();
      unsubDeals();
      unsubApps();
      unsubConvs();
    };
  }, [uid]);

  const refreshWorkersDirectory = async () => {
    try {
      const [seededRes, dirWorkers] = await Promise.all([
        apiFetch<{ workers: PublicWorkerCard[] }>('/api/workers/seeded'),
        listPublicWorkerDirectory().catch(() => [] as PublicWorkerCard[]),
      ]);
      const map = new Map<string, PublicWorkerCard>();
      for (const w of seededRes.workers) map.set(w.uid, w);
      for (const w of dirWorkers) map.set(w.uid, w);
      setAllWorkers(Array.from(map.values()).filter((w) => !w.flagged));
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    void refreshWorkersDirectory();
  }, []);

  const openContractorProfileEditor = () => {
    triggerHaptic(14);
    const ci = normalizeCityValue(
      contractorProfile?.city || defaultCity,
      contractorProfile?.province,
      contractorProfile?.customCity
    );
    setProfileBizName(contractorProfile?.businessName || '');
    setProfileCityVal({
      city: ci.city,
      cityId: contractorProfile?.cityId || ci.cityId,
      province: contractorProfile?.province || ci.province,
      customCity: contractorProfile?.customCity ?? ci.customCity,
    });
    setProfileAddrVal({
      address: contractorProfile?.address || '',
      addressParts: contractorProfile?.addressParts,
      localityHint: contractorProfile?.localityHint || '',
      coords: null,
    });
    setProfileShowFullAddress(Boolean(contractorProfile?.showFullAddress));
    setProfileCustomSkills(contractorProfile?.customSkills || []);
    setProfileEditOpen(true);
    void loadContractorPrivateLocation(uid).then((priv) => {
      if (priv) {
        setProfileAddrVal((prev) => ({
          address: priv.address || prev.address,
          addressParts: priv.addressParts || prev.addressParts,
          localityHint: priv.localityHint || prev.localityHint,
          coords: priv.coords || prev.coords,
        }));
      }
    });
  };

  const handleSaveContractorProfile = async () => {
    if (!profileCityVal.city.trim()) {
      setFeedback(language === 'ur' ? 'براہ کرم اپنا شہر منتخب کریں۔' : 'Please select your city.');
      return;
    }
    setSavingContractorProfile(true);
    try {
      await saveContractorProfileWithPrivacy({
        profile: {
          uid,
          displayName: userDoc!.name,
          businessName: profileBizName.trim(),
          city: profileCityVal.city,
          cityId: profileCityVal.cityId,
          province: profileCityVal.province,
          customCity: profileCityVal.customCity,
          customSkills: profileCustomSkills,
          address: profileShowFullAddress ? profileAddrVal.address : '',
          addressParts: profileShowFullAddress ? profileAddrVal.addressParts : {},
          localityHint: profileAddrVal.localityHint,
          showFullAddress: profileShowFullAddress,
          avgRating: contractorProfile?.avgRating || 0,
          ratingCount: contractorProfile?.ratingCount || 0,
          jobsPosted: contractorProfile?.jobsPosted || 0,
          jobsCompleted: contractorProfile?.jobsCompleted || 0,
          flagged: contractorProfile?.flagged || false,
        },
        privateAddress: profileAddrVal.address,
        addressParts: profileAddrVal.addressParts,
        coords: profileAddrVal.coords,
      });
      triggerHaptic([18, 22]);
      setProfileEditOpen(false);
      setFeedback(
        language === 'ur' ? 'ٹھیکیدار پروفائل محفوظ ہو گئی۔' : 'Contractor profile updated.'
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not update profile');
    } finally {
      setSavingContractorProfile(false);
    }
  };

  const runMatchingForJob = async (job: JobDoc) => {
    setSelectedJob(job);
    setTab('matches');
    setMatchingBusy(true);
    setFeedback('');
    try {
      const dirWorkers = await listPublicWorkerDirectory().catch(() => [] as PublicWorkerCard[]);
      const res = await apiFetch<{
        candidates: MatchCandidateResult[];
        noteUr: string;
        noteEn: string;
      }>('/api/agents/matching', {
        method: 'POST',
        body: JSON.stringify({
          jobId: job.id,
          job: {
            skill: job.skill,
            customSkills: job.customSkills,
            city: job.city,
            province: job.province,
            localityHint: job.localityHint,
            date: job.date,
            headcount: job.headcount,
            offeredWage: job.offeredWage,
          },
          firestoreWorkers: dirWorkers,
        }),
      });
      setMatches(res.candidates);
      setMatchNoteUr(res.noteUr);
      setMatchNoteEn(res.noteEn);
      speakText(language === 'ur' ? res.noteUr : res.noteEn, language);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Matching failed');
    } finally {
      setMatchingBusy(false);
    }
  };

  const confirmAndPostJob = async (draft: JobDraft) => {
    const effectiveSkill = draft.skill || draft.customSkills?.[0]?.mappedSkillId || 'mason';
    const cityStr = (draft.city || '').trim();
    if (!cityStr || !draft.headcount || !draft.date || !draft.offeredWage) {
      setFeedback(
        language === 'ur'
          ? 'شہر، تعداد، تاریخ اور دیہاڑی مکمل کریں۔'
          : 'Please fill city, headcount, date, and offered wage.'
      );
      return;
    }
    setIntakeBusy(true);
    setFeedback('');
    try {
      const created = await createJobDocument({
        contractorId: uid,
        contractorName: contractorProfile?.businessName || userDoc!.name,
        skill: effectiveSkill,
        customSkills: draft.customSkills,
        headcount: draft.headcount,
        city: cityStr,
        province: draft.province,
        customCity: draft.customCity ?? undefined,
        address: draft.address,
        addressParts: draft.addressParts,
        localityHint: draft.localityHint,
        coords: draft.coords,
        showFullAddressPublic: draft.showFullAddressPublic,
        date: draft.date,
        startTime: draft.startTime || '08:00',
        durationDays: draft.durationDays || 1,
        offeredWage: draft.offeredWage,
        notes: draft.notes || '',
      });
      triggerHaptic([24, 30, 36]);
      await runMatchingForJob(created);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create job');
    } finally {
      setIntakeBusy(false);
    }
  };

  const handleInviteCandidate = async (candidate: MatchCandidateResult, openNegotiation = false) => {
    if (!selectedJob) return;
    setFeedback('');
    try {
      const offer = await sendJobOfferToWorker({
        job: selectedJob,
        worker: candidate.worker,
        matchScore: candidate.score,
        matchReasonUr: candidate.reasonUr,
        matchReasonEn: candidate.reasonEn,
        distanceKm: candidate.distanceKm,
      });
      triggerHaptic(18);
      if (openNegotiation) {
        setActiveOffer(offer);
        setTab('negotiation');
      } else {
        setFeedback(
          language === 'ur'
            ? `${candidate.worker.displayName} کو کام کی دعوت بھیج دی گئی ہے۔`
            : `Invitation sent to ${candidate.worker.displayName}.`
        );
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to invite worker');
    }
  };

  const handleInviteTopN = async (count = 3) => {
    if (!selectedJob || matches.length === 0) return;
    setFeedback('');
    const top = matches.slice(0, count);
    try {
      const createdOffers: OfferDoc[] = [];
      for (const c of top) {
        const offer = await sendJobOfferToWorker({
          job: selectedJob,
          worker: c.worker,
          matchScore: c.score,
          matchReasonUr: c.reasonUr,
          matchReasonEn: c.reasonEn,
          distanceKm: c.distanceKm,
        });
        createdOffers.push(offer);
      }
      triggerHaptic([20, 30, 30]);
      if (createdOffers[0]) {
        setActiveOffer(createdOffers[0]);
        setTab('negotiation');
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to invite top workers');
    }
  };

  const openNewVoiceJob = () => {
    triggerHaptic(20);
    setJobDraft({
      skill: 'mason',
      customSkills: [],
      city: defaultCity,
      cityId: contractorProfile?.cityId || defaultCityNorm.cityId,
      province: defaultProvince,
      customCity: contractorProfile?.customCity ?? defaultCityNorm.customCity,
      address: '',
      localityHint: '',
      showFullAddressPublic: false,
      date: tomorrowIso,
      startTime: '08:00',
      durationDays: 1,
      headcount: 1,
      offeredWage: 3200,
      notes: '',
    });
    setTab('post_job');
  };

  // Real computed Cost Saved & Reliability metrics (unchanged)
  const totalSpent = deals
    .filter((d) => d.status !== 'cancelled')
    .reduce((sum, d) => sum + d.finalWage * (d.durationDays || 1), 0);
  const completedDealsCount = deals.filter((d) => d.status === 'completed' || d.status === 'confirmed').length;
  const callsAvoided = Math.max(offers.length * 3, deals.length * 5);
  const avgFillMins = deals.length > 0 ? Math.max(3, Math.round(12 / Math.min(4, deals.length) + 2)) : 0;

  const activeJobs = jobs.filter(
    (j) =>
      (j.status === 'open' || j.status === 'matching' || j.status === 'partially_filled' || j.status === 'paused') &&
      !isListingExpired(j)
  );
  const filledJobs = jobs.filter((j) => j.status === 'filled' || j.status === 'completed');
  const draftJobs = jobs.filter((j) => j.status === 'draft');
  const closedExpiredJobs = jobs.filter(
    (j) =>
      j.status === 'closed' ||
      j.status === 'expired' ||
      j.status === 'cancelled' ||
      j.status === 'hidden' ||
      ((j.status === 'open' || j.status === 'paused') && isListingExpired(j))
  );
  const filteredListings =
    listingsSubTab === 'active'
      ? activeJobs
      : listingsSubTab === 'filled'
        ? filledJobs
        : listingsSubTab === 'drafts'
          ? draftJobs
          : closedExpiredJobs;

  const unreadMessagesCount = conversations.reduce((sum, c) => sum + (c.unreadCounts?.[uid] || 0), 0);
  const jobOffers = selectedJob ? offers.filter((o) => o.jobId === selectedJob.id) : [];
  const jobDeals = selectedJob ? deals.filter((d) => d.jobId === selectedJob.id) : [];
  const jobApplications = selectedJob ? applications.filter((a) => a.jobId === selectedJob.id) : [];
  const BackArrow = language === 'ur' ? ArrowRight : ArrowLeft;

  const openCreateListingWizard = (editTarget: JobDoc | null = null, duplicateTarget: JobDoc | null = null) => {
    triggerHaptic(18);
    setEditingJob(editTarget);
    setDuplicateJob(duplicateTarget);
    setTab('create_listing');
  };

  const handleSendOfferToApplicant = async (app: ApplicationDoc) => {
    const job = jobs.find((j) => j.id === app.jobId) || selectedJob;
    if (!job) return;
    try {
      const workerCard: PublicWorkerCard = {
        uid: app.workerId,
        displayName: app.workerName,
        skills: app.workerSkills,
        customSkills: app.workerCustomSkills,
        experienceYears: 3,
        city: app.workerCity,
        province: app.workerProvince,
        localityHint: app.workerLocalityHint,
        availability: ['daily'],
        avgRating: app.workerRating,
        ratingCount: app.workerJobsCompleted > 0 ? 1 : 0,
        jobsCompleted: app.workerJobsCompleted,
        completionRate: 95,
        noShows: 0,
        isAvailable: true,
        flagged: false,
      };
      const offer = await sendJobOfferToWorker({
        job,
        worker: workerCard,
        matchScore: app.matchScore || 80,
        matchReasonUr: app.matchReasonUr || 'درخواست دہندہ',
        matchReasonEn: app.matchReasonEn || 'Job applicant',
        distanceKm: app.distanceKm || 4,
      });
      await updateApplicationStatusByContractor(app.id, 'offered').catch(() => {});
      setSelectedJob(job);
      setActiveOffer(offer);
      setTab('negotiation');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not send offer');
    }
  };

  const openDirectWorkerModal = (worker: PublicWorkerCard, mode: 'dm' | 'offer', preferredJobId?: string) => {
    triggerHaptic(16);
    const defaultJob =
      (preferredJobId ? activeJobs.find((j) => j.id === preferredJobId) : undefined) || activeJobs[0];
    const targetCityInfo = normalizeCityValue(
      worker.city || defaultJob?.city || defaultCity,
      worker.province || defaultJob?.province || defaultProvince,
      worker.customCity
    );
    setDirectTarget({ worker, mode });
    setDirectJobChoice(defaultJob ? defaultJob.id : 'custom');
    setDirectSkill(worker.skills?.[0] || defaultJob?.skill || 'mason');
    setDirectCustomSkills(defaultJob?.customSkills || worker.customSkills?.slice(0, 2) || []);
    setDirectCityVal({
      city: targetCityInfo.city,
      cityId: targetCityInfo.cityId,
      province: targetCityInfo.province,
      customCity: targetCityInfo.customCity,
    });
    setDirectAddrVal({
      address: defaultJob?.address || '',
      localityHint: defaultJob?.localityHint || worker.localityHint || '',
      coords: null,
    });
    setDirectWage(defaultJob?.offeredWage || 3200);
    setDirectDate(defaultJob?.date || tomorrowIso);
    setDirectMessage('');
  };

  const handleSubmitDirectWorkerAction = async () => {
    if (!directTarget) return;
    const { worker, mode } = directTarget;
    const contractorName = contractorProfile?.businessName || userDoc!.name;
    const selectedExistingJob =
      directJobChoice !== 'custom' ? jobs.find((j) => j.id === directJobChoice) || null : null;
    const targetCity = directCityVal.city || defaultCity;
    const targetCityLabel = getLocalizedCityName(targetCity, language, directCityVal.province);
    const locLabel = directAddrVal.localityHint ? `${directAddrVal.localityHint}, ${targetCityLabel}` : targetCityLabel;
    const safeWage = Math.max(500, Math.min(30000, Math.round(directWage || 3200)));
    const safeDate = (directDate || tomorrowIso).slice(0, 20);
    const msgText = directMessage.trim().slice(0, 500);

    setDirectBusy(true);
    try {
      if (mode === 'dm') {
        const proposalSkillLabel =
          directCustomSkills[0]?.text || getSkillLabel(directSkill, language);
        const targetJob: JobDoc = selectedExistingJob || {
          id: 'direct_dm',
          contractorId: uid,
          contractorName,
          skill: directSkill,
          customSkills: directCustomSkills,
          headcount: 1,
          filledCount: 0,
          city: targetCity,
          cityId: directCityVal.cityId,
          province: directCityVal.province,
          customCity: directCityVal.customCity,
          address: directAddrVal.address,
          localityHint: directAddrVal.localityHint,
          date: safeDate,
          startTime: '08:00',
          durationDays: 1,
          offeredWage: safeWage,
          notes: msgText,
          invitedWorkerIds: [],
          status: 'open',
          title:
            language === 'ur'
              ? `براہِ راست تجویز: ${proposalSkillLabel} (${locLabel})`
              : `Direct Proposal: ${proposalSkillLabel} (${locLabel})`,
          wageType: 'daily',
          wageMin: safeWage,
          wageMax: safeWage,
        };

        const initialLine =
          msgText ||
          (language === 'ur'
            ? `السلام علیکم ${worker.displayName}، کیا آپ ${locLabel} میں ${proposalSkillLabel} کے کام کے لیے دستیاب ہیں؟`
            : `Assalam-o-Alaikum ${worker.displayName}, are you available for ${proposalSkillLabel} work in ${locLabel}?`);

        const conv = await getOrCreateMarketplaceConversation({
          job: targetJob,
          workerId: worker.uid,
          workerName: worker.displayName,
          initialMessage: initialLine,
          customWageSummary: `PKR ${safeWage.toLocaleString('en-US')} / day`,
          initiatedBy: 'contractor',
        });

        await sendConversationMessage({
          conversation: conv,
          senderId: uid,
          senderRole: 'contractor',
          type: 'text',
          text: initialLine,
          recipientUid: worker.uid,
          senderName: contractorName,
        }).catch(() => {});

        triggerHaptic([18, 22]);
        setDirectTarget(null);
        setActiveConvId(conv.id);
        setTab('messages');
        setFeedback(
          language === 'ur'
            ? `${worker.displayName} کے ساتھ پیغام شروع ہو گیا۔`
            : `Chat opened with ${worker.displayName}.`
        );
      } else {
        const offerJob =
          selectedExistingJob ||
          (await createJobDocument({
            contractorId: uid,
            contractorName,
            skill: directSkill,
            customSkills: directCustomSkills,
            headcount: 1,
            city: targetCity,
            province: directCityVal.province,
            customCity: directCityVal.customCity,
            address: directAddrVal.address,
            addressParts: directAddrVal.addressParts,
            localityHint: directAddrVal.localityHint,
            coords: directAddrVal.coords,
            date: safeDate,
            startTime: '08:00',
            durationDays: 1,
            offeredWage: safeWage,
            notes: msgText,
          }));

        const offer = await sendJobOfferToWorker({
          job: offerJob,
          worker,
          matchScore: 88,
          matchReasonUr: 'ٹھیکیدار کی براہِ راست پیشکش',
          matchReasonEn: 'Direct proposal from contractor',
          distanceKm: worker.city.toLowerCase() === offerJob.city.toLowerCase() ? 4 : 25,
        });

        if (msgText) {
          const conv = await getOrCreateMarketplaceConversation({
            job: offerJob,
            workerId: worker.uid,
            workerName: worker.displayName,
            initialMessage: msgText,
            initiatedBy: 'contractor',
          });
          await sendConversationMessage({
            conversation: conv,
            senderId: uid,
            senderRole: 'contractor',
            type: 'text',
            text: msgText,
            recipientUid: worker.uid,
            senderName: contractorName,
          }).catch(() => {});
        }

        triggerHaptic([20, 28]);
        setDirectTarget(null);
        setSelectedJob(offerJob);
        setActiveOffer(offer);
        setTab('negotiation');
        setFeedback(
          language === 'ur'
            ? `${worker.displayName} کو کام کی آفر بھیج دی گئی۔`
            : `Offer sent to ${worker.displayName}.`
        );
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not send message or offer');
    } finally {
      setDirectBusy(false);
    }
  };

  const handleSendOfferFromConversation = async (conv: ConversationDoc) => {
    const job = jobs.find((j) => j.id === conv.jobId);
    if (!job) {
      const matchedWorker = allWorkers.find((w) => w.uid === conv.workerId);
      const fallbackWorker: PublicWorkerCard = matchedWorker || {
        uid: conv.workerId,
        displayName: conv.workerName,
        skills: ['mason'],
        experienceYears: 2,
        city: defaultCity,
        province: defaultProvince,
        availability: ['daily'],
        avgRating: 0,
        ratingCount: 0,
        jobsCompleted: 0,
        completionRate: 100,
        noShows: 0,
        isAvailable: true,
        flagged: false,
      };
      openDirectWorkerModal(fallbackWorker, 'offer');
      return;
    }
    const existingApp = applications.find((a) => a.jobId === job.id && a.workerId === conv.workerId);
    const workerCard: PublicWorkerCard = {
      uid: conv.workerId,
      displayName: conv.workerName,
      skills: existingApp?.workerSkills || [job.skill],
      customSkills: existingApp?.workerCustomSkills || job.customSkills,
      experienceYears: 3,
      city: existingApp?.workerCity || job.city,
      province: existingApp?.workerProvince || job.province,
      localityHint: existingApp?.workerLocalityHint || '',
      availability: ['daily'],
      avgRating: existingApp?.workerRating || 0,
      ratingCount: 0,
      jobsCompleted: existingApp?.workerJobsCompleted || 0,
      completionRate: 100,
      noShows: 0,
      isAvailable: true,
      flagged: false,
    };
    try {
      const offer = await sendJobOfferToWorker({
        job,
        worker: workerCard,
        matchScore: existingApp?.matchScore || 82,
        matchReasonUr: existingApp?.matchReasonUr || 'چیٹ سے منتخب',
        matchReasonEn: existingApp?.matchReasonEn || 'Selected via chat',
        distanceKm: existingApp?.distanceKm || 4,
      });
      if (existingApp) {
        await updateApplicationStatusByContractor(existingApp.id, 'offered').catch(() => {});
      }
      setSelectedJob(job);
      setActiveOffer(offer);
      setTab('negotiation');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not start offer negotiation');
    }
  };

  const screenTitle =
    tab === 'create_listing'
      ? editingJob
        ? language === 'ur'
          ? 'اشتہار میں ترمیم'
          : 'Edit Listing'
        : language === 'ur'
          ? 'نیا اشتہار بنائیں'
          : 'Create Listing'
      : tab === 'listing_applicants'
        ? language === 'ur'
          ? 'درخواست دہندگان'
          : 'Applicants'
        : tab === 'messages'
          ? language === 'ur'
            ? 'پیغامات'
            : 'Messages'
          : tab === 'post_job'
            ? t('postJobVoice', language)
            : tab === 'matches'
              ? language === 'ur'
                ? 'موزوں مزدور'
                : 'Matches'
              : tab === 'negotiation'
                ? language === 'ur'
                  ? 'مذاکرات'
                  : 'Negotiation'
                : tab === 'jobs'
                  ? language === 'ur'
                    ? 'میرے اشتہارات'
                    : 'My Listings'
                  : tab === 'job_detail'
                    ? language === 'ur'
                      ? 'کام کی تفصیل'
                      : 'Job Detail'
                    : tab === 'workers'
                      ? t('workersDir', language)
                      : tab === 'history'
                        ? t('reportsHistory', language)
                        : '';

  return (
    <div className="max-w-4xl mx-auto px-5 pt-2 pb-28 space-y-6">
      <ToastBanner message={feedback} onDone={() => setFeedback('')} />

      {/* Sub-page transparent 56px Top Bar */}
      {tab !== 'home' && (
        <div className="h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              setTab(
                tab === 'job_detail' || tab === 'listing_applicants' || tab === 'create_listing'
                  ? 'jobs'
                  : 'home'
              )
            }
            aria-label={t('back', language)}
            className="min-h-[48px] min-w-[48px] rounded-full bg-white text-[#292D3A] flex items-center justify-center active:scale-[0.98] transition-transform"
          >
            <BackArrow className="w-5 h-5" strokeWidth={2} />
          </button>
          <h2 className="type-heading text-[#292D3A] truncate">{screenTitle}</h2>
          <SpeakButton
            text={
              tab === 'post_job'
                ? language === 'ur'
                  ? 'کام کی تفصیلات منتخب کریں اور ہر خانے میں مائیک دبا کر بولیں یا ٹائپ کریں۔'
                  : 'Fill the quick job details below using tap or inline voice on any field.'
                : tab === 'matches'
                  ? language === 'ur'
                    ? matchNoteUr || `${matches.length} موزوں مزدور ملے ہیں۔`
                    : matchNoteEn || `Found ${matches.length} matched workers.`
                  : screenTitle
            }
            language={language}
            compact
          />
        </div>
      )}

      {/* ================= 1. CONTRACTOR HOME ================= */}
      {tab === 'home' && (
        <div className="space-y-6 animate-card-in">
          {/* Greeting + Profile Edit & Speaker Buttons */}
          <div className="flex items-start justify-between gap-3 pt-2">
            <div className="space-y-1 min-w-0">
              <h1 className="type-title text-[#292D3A]">
                {language === 'ur' ? `السلام علیکم، ${userDoc?.name}` : `Hi, ${userDoc?.name}`}
              </h1>
              <p className="type-caption text-[#292D3A]/65 truncate">
                {contractorProfile?.businessName ? `${contractorProfile.businessName} · ` : ''}
                {getLocalizedCityName(defaultCity, language, defaultProvince)} · {activeJobs.length}{' '}
                {language === 'ur' ? 'جاری جابز' : 'active jobs'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={openContractorProfileEditor}
                className="min-h-[42px] px-3.5 rounded-full bg-white border border-[#292D3A]/15 text-[#292D3A] type-caption font-medium inline-flex items-center gap-1.5 active:scale-[0.98]"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#3B1EFF]" strokeWidth={2} />
                <span>{language === 'ur' ? 'پروفائل' : 'Profile'}</span>
              </button>
              <SpeakButton
                text={
                  language === 'ur'
                    ? `السلام علیکم ${userDoc?.name}۔ فوری مزدور تلاش کرنے یا نیا اشتہار شائع کرنے کے لیے نیچے بٹن دبائیں۔`
                    : `Welcome ${userDoc?.name}. Tap Quick Job Match or Publish Detailed Listing below.`
                }
                language={language}
                compact
              />
            </div>
          </div>

          {/* Primary Quick Match Card (uses inline field voice instead of legacy call agent) */}
          <button
            type="button"
            onClick={openNewVoiceJob}
            className="w-full rounded-[28px] bg-[#3B1EFF] text-white p-6 sm:p-7 text-start flex flex-col sm:flex-row items-center justify-between gap-5 shadow-sheet active:scale-[0.98] transition-transform"
          >
            <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-start">
              <div className="w-16 h-16 rounded-full bg-white text-[#3B1EFF] flex items-center justify-center shrink-0">
                <Zap className="w-8 h-8" strokeWidth={2.2} />
              </div>
              <div className="space-y-1">
                <div className="type-title text-white">
                  {language === 'ur' ? 'فوری کام پوسٹ کریں' : 'Quick Job Post & Match'}
                </div>
                <p className="type-caption text-white/80">
                  {language === 'ur'
                    ? 'ہر خانے میں مائیک دبا کر بولیں یا ٹائپ کریں اور فوری موزوں مزدور پائیں'
                    : 'Fill fields by voice or tap — instantly match nearby workers'}
                </p>
              </div>
            </div>
            <AppBrandIcon size="md" withBackdrop className="shrink-0" />
          </button>

          {/* Publish Detailed Marketplace Listing CTA */}
          <button
            type="button"
            onClick={() => openCreateListingWizard(null, null)}
            className="w-full min-h-[64px] px-6 rounded-[20px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-between gap-3 active:scale-[0.98] transition-transform"
          >
            <div className="flex items-center gap-3">
              <Plus className="w-6 h-6" strokeWidth={2.2} />
              <span>
                {language === 'ur'
                  ? 'تفصیلی اشتہار شائع کریں (Marketplace)'
                  : 'Publish Detailed Job Listing'}
              </span>
            </div>
            <span className="px-3 py-1 rounded-full bg-[#292D3A] text-white type-caption font-medium">
              {language === 'ur' ? 'نیا' : 'Live'}
            </span>
          </button>

          {/* 3 Clean White Navigation Tiles: Meri Jobs, Workers, History */}
          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => setTab('jobs')}
              className="min-h-[124px] p-4 rounded-[20px] bg-white text-start flex flex-col justify-between active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between w-full">
                <div className="w-11 h-11 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center">
                  <ClipboardList className="w-5 h-5" strokeWidth={2} />
                </div>
                <span className="type-heading text-[#292D3A] tabular-nums">{jobs.length}</span>
              </div>
              <span className="type-caption font-medium text-[#292D3A]">{t('myJobs', language)}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void refreshWorkersDirectory();
                setTab('workers');
              }}
              className="min-h-[124px] p-4 rounded-[20px] bg-white text-start flex flex-col justify-between active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between w-full">
                <div className="w-11 h-11 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center">
                  <Users className="w-5 h-5" strokeWidth={2} />
                </div>
                <span className="type-heading text-[#292D3A] tabular-nums">{allWorkers.length}</span>
              </div>
              <span className="type-caption font-medium text-[#292D3A]">
                {language === 'ur' ? 'مزدور' : 'Workers'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('history')}
              className="min-h-[124px] p-4 rounded-[20px] bg-white text-start flex flex-col justify-between active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between w-full">
                <div className="w-11 h-11 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center">
                  <BarChart3 className="w-5 h-5" strokeWidth={2} />
                </div>
                <span className="type-caption font-medium text-[#3B1EFF] tabular-nums">
                  {completedDealsCount}
                </span>
              </div>
              <span className="type-caption font-medium text-[#292D3A]">
                {language === 'ur' ? 'ہسٹری' : 'History'}
              </span>
            </button>
          </div>

          {/* Short List of Active Jobs with Status Chips & Fill Progress */}
          {activeJobs.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="type-heading text-[#292D3A]">
                  {language === 'ur' ? 'جاری کام' : 'Active Jobs'}
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('jobs')}
                  className="type-caption font-medium text-[#3B1EFF]"
                >
                  {language === 'ur' ? 'سب دیکھیں' : 'View all'}
                </button>
              </div>
              <div className="space-y-3">
                {activeJobs.slice(0, 3).map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => {
                      setSelectedJob(job);
                      setTab('job_detail');
                    }}
                    className="w-full bg-white rounded-[20px] p-5 text-start space-y-3 active:scale-[0.98] transition-transform"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <h3 className="type-heading text-[#292D3A] truncate">
                          {getSkillLabel(job.skill, language)}
                        </h3>
                        <p className="type-caption text-[#292D3A]/65 truncate">
                          {job.localityHint ? `${job.localityHint}, ` : ''}
                          {getLocalizedCityName(job.city, language, job.province)} · {job.date}
                        </p>
                      </div>
                      <StatusChip status={job.status} language={language} />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between type-caption">
                        <span className="text-[#292D3A]/65 tabular-nums">
                          {job.filledCount || 0} / {job.headcount}{' '}
                          {language === 'ur' ? 'مزدور پکے' : 'workers confirmed'}
                        </span>
                        <span className="font-medium text-[#292D3A] tabular-nums">
                          {formatWage(job.offeredWage, language)}
                        </span>
                      </div>
                      <SegmentedFillBar filled={job.filledCount || 0} total={job.headcount} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= 2. QUICK JOB POST (UNIFIED FORM WITH INLINE VOICE ON FIELDS) ================= */}
      {tab === 'post_job' && (
        <div className="space-y-5 animate-card-in">
          <div className="bg-white rounded-[20px] p-5 space-y-5">
            <SkillPicker
              label={language === 'ur' ? 'ہنر منتخب کریں' : 'Skill Needed'}
              mode="single"
              selectedSkills={[jobDraft.skill || 'mason']}
              onChangeSkills={(next) => setJobDraft((p) => ({ ...p, skill: next[0] || 'mason' }))}
              customSkills={jobDraft.customSkills || []}
              onChangeCustomSkills={(next) => setJobDraft((p) => ({ ...p, customSkills: next }))}
              maxCustom={2}
              language={language}
            />

            <CityPickerField
              label={t('city', language)}
              required
              value={{
                city: jobDraft.city || defaultCity,
                cityId: jobDraft.cityId,
                province: jobDraft.province,
                customCity: jobDraft.customCity,
              }}
              onChange={(picked) =>
                setJobDraft((p) => ({
                  ...p,
                  city: picked.city,
                  cityId: picked.cityId,
                  province: picked.province,
                  customCity: picked.customCity,
                }))
              }
              language={language}
            />

            <AddressField
              id="quick-job-address"
              city={jobDraft.city}
              value={{
                address: jobDraft.address || '',
                addressParts: jobDraft.addressParts,
                localityHint: jobDraft.localityHint,
                coords: jobDraft.coords,
              }}
              onChange={(addrVal) =>
                setJobDraft((p) => ({
                  ...p,
                  address: addrVal.address,
                  addressParts: addrVal.addressParts,
                  localityHint: addrVal.localityHint,
                  coords: addrVal.coords,
                }))
              }
              language={language}
              showGeolocation
            />

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(jobDraft.showFullAddressPublic)}
              onClick={() =>
                setJobDraft((p) => ({ ...p, showFullAddressPublic: !p.showFullAddressPublic }))
              }
              className="w-full min-h-[48px] px-4 py-2 rounded-[14px] bg-[#D7E8FA]/35 flex items-center justify-between gap-3 text-start"
            >
              <span className="type-caption font-medium text-[#292D3A]">
                {t('showFullAddressPublic', language)}
              </span>
              <span
                className={`px-3 py-1 rounded-full text-[12px] font-medium shrink-0 ${
                  jobDraft.showFullAddressPublic
                    ? 'bg-[#5DF9C0] text-[#292D3A]'
                    : 'bg-[#292D3A]/15 text-[#292D3A]/70'
                }`}
              >
                {jobDraft.showFullAddressPublic ? (language === 'ur' ? 'آن' : 'On') : language === 'ur' ? 'بند' : 'Off'}
              </span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                <label className="type-caption font-medium text-[#292D3A] block">
                  {language === 'ur' ? 'تعداد (مزدور)' : 'Headcount'}
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setJobDraft((p) => ({ ...p, headcount: Math.max(1, (p.headcount || 1) - 1) }))}
                    className="min-h-[56px] min-w-[48px] rounded-[14px] bg-white border border-[#292D3A]/15 flex items-center justify-center shrink-0"
                    aria-label="Decrease headcount"
                  >
                    <Minus className="w-4 h-4" strokeWidth={2} />
                  </button>
                  <div className="flex-1 min-w-0">
                    <VoiceInput
                      id="quick-job-headcount"
                      voiceMode="number"
                      dir="ltr"
                      value={String(jobDraft.headcount || 1)}
                      onChange={(v) => {
                        const digits = v.replace(/[^\d]/g, '');
                        setJobDraft((p) => ({
                          ...p,
                          headcount: digits ? Math.max(1, Math.min(50, Number(digits))) : 1,
                        }));
                      }}
                      language={language}
                      promptText={language === 'ur' ? 'کتنے مزدور چاہئیں بولیں یا لکھیں' : 'Speak or enter number of workers'}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setJobDraft((p) => ({ ...p, headcount: Math.min(50, (p.headcount || 1) + 1) }))}
                    className="min-h-[56px] min-w-[48px] rounded-[14px] bg-white border border-[#292D3A]/15 flex items-center justify-center shrink-0"
                    aria-label="Increase headcount"
                  >
                    <Plus className="w-4 h-4" strokeWidth={2} />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="type-caption font-medium text-[#292D3A] block">
                  {language === 'ur' ? 'تاریخ' : 'Date'}
                </label>
                <input
                  type="date"
                  value={jobDraft.date || tomorrowIso}
                  onChange={(e) => setJobDraft((p) => ({ ...p, date: e.target.value }))}
                  className="w-full min-h-[56px] px-4 rounded-[16px] bg-[#D7E8FA]/45 text-[#292D3A] type-body tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
                />
              </div>

              <VoiceInput
                id="quick-job-wage"
                label={language === 'ur' ? 'دیہاڑی (PKR)' : 'Offered Wage (PKR)'}
                promptText={language === 'ur' ? 'روزانہ دیہاڑی روپے میں بولیں یا لکھیں' : 'Speak or enter daily wage in PKR'}
                voiceMode="number"
                dir="ltr"
                value={jobDraft.offeredWage ? String(jobDraft.offeredWage) : '3200'}
                onChange={(v) => {
                  const digits = v.replace(/[^\d]/g, '');
                  setJobDraft((p) => ({
                    ...p,
                    offeredWage: digits ? Math.min(30000, Number(digits)) : 0,
                  }));
                }}
                language={language}
                placeholder="3200"
              />
            </div>

            <VoiceTextarea
              id="quick-job-notes"
              rows={3}
              maxLength={500}
              value={jobDraft.notes || ''}
              onChange={(v) => setJobDraft((p) => ({ ...p, notes: v }))}
              language={language}
              label={language === 'ur' ? 'کام کی مختصر تفصیل (اختیاری)' : 'Work Notes (optional)'}
              promptText={language === 'ur' ? 'کام کی مختصر تفصیل بولیں یا لکھیں' : 'Speak or write short job notes'}
              placeholder={language === 'ur' ? 'مثلاً صبح 8 بجے پہنچنا ہے، سامان موجود ہے...' : 'e.g. Start 8am, tools provided...'}
            />

            <button
              type="button"
              disabled={intakeBusy}
              onClick={() =>
                void confirmAndPostJob({
                  ...jobDraft,
                  skill: jobDraft.skill || 'mason',
                  city: jobDraft.city || defaultCity,
                  date: jobDraft.date || tomorrowIso,
                  headcount: jobDraft.headcount || 1,
                  offeredWage: Math.max(500, jobDraft.offeredWage || 3200),
                })
              }
              className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
            >
              {intakeBusy ? (
                <Soundbars mode="loading" tone="white" size="sm" />
              ) : (
                <CheckCircle2 className="w-5 h-5" strokeWidth={2} />
              )}
              <span>{language === 'ur' ? 'کام پوسٹ کریں اور مزدور دکھائیں' : 'Post Job & Match Workers'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= 3. MATCHES (MATCHING AGENT) ================= */}
      {tab === 'matches' && selectedJob && (
        <div className="space-y-4 pb-20 animate-card-in">
          <div className="bg-white rounded-[20px] p-5 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="type-heading text-[#292D3A]">
                  {selectedJob.headcount}x {getSkillLabel(selectedJob.skill, language)}
                </h3>
                <p className="type-caption text-[#292D3A]/65 tabular-nums">
                  {selectedJob.localityHint ? `${selectedJob.localityHint}, ` : ''}
                  {getLocalizedCityName(selectedJob.city, language, selectedJob.province)} · {selectedJob.date}
                </p>
              </div>
              <div className="type-title text-[#3B1EFF] tabular-nums shrink-0">
                {formatWage(selectedJob.offeredWage, language)}
              </div>
            </div>
            {(matchNoteUr || matchNoteEn) && (
              <p className="type-caption text-[#292D3A]/65 pt-1">
                {language === 'ur' ? matchNoteUr : matchNoteEn}
              </p>
            )}
          </div>

          {matchingBusy ? (
            <div className="bg-white rounded-[20px] p-10 flex flex-col items-center gap-4 text-center">
              <Soundbars mode="thinking" tone="ocean" size="lg" />
              <p className="type-body text-[#292D3A]/65">
                {language === 'ur' ? 'بہترین مزدور تلاش کیے جا رہے ہیں...' : 'Finding best available workers...'}
              </p>
            </div>
          ) : matches.length === 0 ? (
            <EmptyState
              title={language === 'ur' ? 'کوئی دستیاب مزدور نہیں ملا' : 'No matching workers found'}
              message={
                language === 'ur'
                  ? 'دوسرا شہر یا تاریخ آزمائیں۔'
                  : 'Try posting with a nearby city or another date.'
              }
              actionLabel={t('postJobVoice', language)}
              onAction={openNewVoiceJob}
            />
          ) : (
            <div className="space-y-3">
              {matches.map((cand) => {
                const existingOffer = jobOffers.find((o) => o.workerId === cand.worker.uid);
                return (
                  <div
                    key={cand.worker.uid}
                    className="bg-white rounded-[20px] p-5 space-y-4 animate-card-in"
                  >
                    <div className="flex items-start gap-3.5">
                      <AvatarInitials name={cand.worker.displayName} />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="type-heading text-[#292D3A] truncate">{cand.worker.displayName}</h3>
                          <span className="type-caption font-medium text-[#3B1EFF] tabular-nums shrink-0">
                            {cand.score}/100
                          </span>
                        </div>
                        <div className="flex items-center gap-3 type-caption text-[#292D3A]/65 tabular-nums">
                          <span className="inline-flex items-center gap-1 text-[#292D3A]">
                            <Star className="w-4 h-4 fill-[#5DF9C0] text-[#292D3A]" strokeWidth={1.8} />
                            {cand.worker.ratingCount > 0 ? cand.worker.avgRating.toFixed(1) : (language === 'ur' ? 'نیا' : 'New')}
                          </span>
                          <span>·</span>
                          <span>{cand.distanceKm} km</span>
                          <span>·</span>
                          <span>{cand.worker.experienceYears}y</span>
                        </div>
                        {/* Thin Ocean Blue linear match score bar */}
                        <div className="h-1.5 w-full rounded-full bg-[#3B1EFF]/10 overflow-hidden mt-1">
                          <div
                            className="h-full rounded-full bg-[#3B1EFF] transition-all"
                            style={{ width: `${Math.min(100, Math.max(8, cand.score))}%` }}
                          />
                        </div>
                        <p className="type-caption text-[#292D3A]/65 pt-1 line-clamp-1">
                          {language === 'ur' ? cand.reasonUr : cand.reasonEn}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1 border-t border-[#292D3A]/10">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const conv = await getOrCreateMarketplaceConversation({
                              job: selectedJob,
                              workerId: cand.worker.uid,
                              workerName: cand.worker.displayName,
                              initiatedBy: 'contractor',
                            });
                            setActiveConvId(conv.id);
                            setTab('messages');
                          } catch (err) {
                            setFeedback(err instanceof Error ? err.message : 'Could not open chat');
                          }
                        }}
                        className="min-h-[56px] px-4 rounded-[16px] bg-[#D7E8FA] text-[#3B1EFF] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                      >
                        <MessageCircle className="w-4 h-4" strokeWidth={2} />
                        <span>{language === 'ur' ? 'پیغام' : 'Message'}</span>
                      </button>

                      {existingOffer ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveOffer(existingOffer);
                            setTab('negotiation');
                          }}
                          className="flex-1 min-h-[56px] px-4 rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98]"
                        >
                          {language === 'ur' ? 'مذاکرات کھولیں' : 'Open Negotiation'}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleInviteCandidate(cand, false)}
                            className="flex-1 min-h-[56px] px-4 rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-caption font-medium active:scale-[0.98]"
                          >
                            {language === 'ur' ? 'دعوت دیں' : 'Invite'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleInviteCandidate(cand, true)}
                            className="flex-1 min-h-[56px] px-4 rounded-[16px] bg-[#3B1EFF] text-white type-caption font-medium active:scale-[0.98]"
                          >
                            {language === 'ur' ? 'دعوت اور بات چیت' : 'Invite & Negotiate'}
                          </button>
                        </>
                      )}

                      {onLaunchDemoSplit && cand.worker.isDemo && (
                        <button
                          type="button"
                          onClick={async () => {
                            const off =
                              existingOffer ||
                              (await sendJobOfferToWorker({
                                job: selectedJob,
                                worker: cand.worker,
                                matchScore: cand.score,
                                matchReasonUr: cand.reasonUr,
                                matchReasonEn: cand.reasonEn,
                                distanceKm: cand.distanceKm,
                              }));
                            onLaunchDemoSplit(off, Math.round(selectedJob.offeredWage * 1.15));
                          }}
                          className="min-h-[56px] px-4 rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-caption font-medium inline-flex items-center gap-1.5 active:scale-[0.98]"
                        >
                          <SplitSquareHorizontal className="w-4 h-4" strokeWidth={2} />
                          <span>{language === 'ur' ? 'اسپلٹ ڈیمو' : 'Split Demo'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Sticky Bottom CTA: Top 3 ko invite karein */}
          {matches.length > 0 && !matchingBusy && (
            <div className="fixed bottom-[76px] inset-x-0 z-20 px-5 pointer-events-none">
              <div className="max-w-4xl mx-auto pointer-events-auto">
                <button
                  type="button"
                  onClick={() => void handleInviteTopN(Math.min(3, matches.length))}
                  className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium shadow-sheet flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform"
                >
                  <Send className="w-5 h-5" strokeWidth={2} />
                  <span>{language === 'ur' ? 'ٹاپ 3 کو دعوت دیں' : 'Top 3 ko invite karein'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= 4. CONTRACTOR NEGOTIATION SCREEN ================= */}
      {tab === 'negotiation' && activeOffer && (
        <div className="space-y-4">
          {selectedJob && jobOffers.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {jobOffers.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setActiveOffer(o)}
                  className={`min-h-[44px] px-4 rounded-full type-caption font-medium whitespace-nowrap shrink-0 transition-all ${
                    activeOffer.id === o.id
                      ? 'bg-[#3B1EFF] text-white'
                      : 'bg-white text-[#292D3A] border border-[#292D3A]/10'
                  }`}
                >
                  {o.workerName}
                </button>
              ))}
            </div>
          )}

          <NegotiationView
            key={activeOffer.id}
            offer={activeOffer}
            role="contractor"
            currentUid={uid}
            language={language}
            demoSimulateWorker={Boolean(activeOffer.isDemoWorker)}
            onDealLocked={() => {
              if (selectedJob) setTab('job_detail');
              else setTab('jobs');
            }}
            onNoDeal={() => {
              if (selectedJob) void runMatchingForJob(selectedJob);
              else setTab('jobs');
            }}
            onBack={() => setTab(selectedJob ? 'job_detail' : 'jobs')}
          />
        </div>
      )}

      {/* ================= 5. MY LISTINGS (ACTIVE / FILLED / DRAFTS / CLOSED-EXPIRED) ================= */}
      {tab === 'jobs' && (
        <div className="space-y-4 animate-card-in">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => openCreateListingWizard(null, null)}
              className="flex-1 min-h-[56px] px-4 rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]"
            >
              <Plus className="w-5 h-5" strokeWidth={2} />
              <span>{language === 'ur' ? 'نیا اشتہار بنائیں' : 'Create Listing'}</span>
            </button>
            <button
              type="button"
              onClick={openNewVoiceJob}
              className="min-h-[56px] px-4 rounded-[16px] bg-[#3B1EFF] text-white type-caption font-medium inline-flex items-center gap-1.5 active:scale-[0.98]"
            >
              <Zap className="w-4 h-4" strokeWidth={2} />
              <span>{language === 'ur' ? 'فوری میچ' : 'Quick Match'}</span>
            </button>
          </div>

          {/* 4 Sub-tabs */}
          <div className="bg-white rounded-full p-1 grid grid-cols-4 gap-1 border border-[#292D3A]/10">
            {(
              [
                { id: 'active', ur: 'جاری', en: 'Active', count: activeJobs.length },
                { id: 'filled', ur: 'مکمل', en: 'Filled', count: filledJobs.length },
                { id: 'drafts', ur: 'مسودے', en: 'Drafts', count: draftJobs.length },
                { id: 'closed', ur: 'بند', en: 'Closed', count: closedExpiredJobs.length },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setListingsSubTab(st.id)}
                className={`min-h-[44px] rounded-full type-caption font-medium tabular-nums ${
                  listingsSubTab === st.id ? 'bg-[#3B1EFF] text-white' : 'text-[#292D3A]/65'
                }`}
              >
                {language === 'ur' ? st.ur : st.en} ({st.count})
              </button>
            ))}
          </div>

          {filteredListings.length === 0 ? (
            <EmptyState
              icon={<Briefcase className="w-6 h-6" strokeWidth={2} />}
              title={language === 'ur' ? 'اس فہرست میں کوئی اشتہار نہیں' : 'No listings in this tab'}
              message={
                language === 'ur'
                  ? 'نیا تفصیلی اشتہار شائع کریں تاکہ پاکستان بھر کے مزدور Explore سے رابطہ کر سکیں۔'
                  : 'Publish a job listing so workers across Pakistan can apply in real time.'
              }
              actionLabel={language === 'ur' ? 'نیا اشتہار بنائیں' : 'Create Listing'}
              onAction={() => openCreateListingWizard(null, null)}
            />
          ) : (
            filteredListings.map((job) => {
              const expired = (job.status === 'open' || job.status === 'paused') && isListingExpired(job);
              const displayStatus = expired ? 'expired' : job.status;
              const appsCount = applications.filter((a) => a.jobId === job.id && a.status !== 'withdrawn').length;
              const unreadForJob = conversations
                .filter((c) => c.jobId === job.id)
                .reduce((sum, c) => sum + (c.unreadCounts?.[uid] || 0), 0);

              return (
                <div key={job.id} className="bg-white rounded-[20px] p-5 space-y-4 border border-[#292D3A]/10">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {job.urgency === 'urgent' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#3B1EFF] text-white text-[12px] font-medium">
                            <Zap className="w-3 h-3 fill-[#5DF9C0] text-[#5DF9C0]" strokeWidth={2} />
                            {language === 'ur' ? 'فوری' : 'Urgent'}
                          </span>
                        )}
                        <StatusChip status={displayStatus} language={language} />
                        {job.editedAt && (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#292D3A]/10 text-[#292D3A]/65 text-[12px]">
                            {language === 'ur' ? 'ترمیم شدہ' : 'Edited'}
                          </span>
                        )}
                      </div>
                      <h3 className="type-heading text-[#292D3A] pt-1">
                        {job.title || getSkillLabel(job.skill, language)}
                      </h3>
                      <p className="type-caption text-[#292D3A]/65 tabular-nums">
                        {job.localityHint ? `${job.localityHint}, ` : ''}
                        {getLocalizedCityName(job.city, language, job.province)} · {job.startDate || job.date}
                      </p>
                    </div>
                    <div className="type-heading text-[#3B1EFF] tabular-nums shrink-0">
                      {formatWageRange(job, language)}
                    </div>
                  </div>

                  {/* Stats row: views, interested, unread messages */}
                  <div className="flex flex-wrap items-center gap-4 type-caption text-[#292D3A]/65 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="w-4 h-4" strokeWidth={2} />
                      {job.viewsCount || 0} {language === 'ur' ? 'مناظر' : 'views'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#3B1EFF] font-medium">
                      <Users className="w-4 h-4" strokeWidth={2} />
                      {Math.max(job.interestedCount || 0, appsCount)} {language === 'ur' ? 'دلچسپی' : 'interested'}
                    </span>
                    {unreadForJob > 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#5DF9C0] text-[#292D3A] font-medium">
                        <MessageCircle className="w-3.5 h-3.5" strokeWidth={2} />
                        {unreadForJob} {language === 'ur' ? 'نئے پیغام' : 'unread'}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="type-caption text-[#292D3A]/65 tabular-nums">
                      {job.filledCount || 0} {language === 'ur' ? 'از' : 'of'} {job.headcount}{' '}
                      {language === 'ur' ? 'مزدور پکے' : 'workers filled'}
                    </div>
                    <SegmentedFillBar filled={job.filledCount || 0} total={job.headcount} />
                  </div>

                  {/* Primary Listing Actions */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedJob(job);
                        setTab('listing_applicants');
                      }}
                      className="min-h-[48px] px-3 rounded-[14px] bg-[#3B1EFF] text-white type-caption font-medium inline-flex items-center justify-center gap-1.5"
                    >
                      <Users className="w-4 h-4" strokeWidth={2} />
                      <span>
                        {language === 'ur' ? `درخواستیں (${appsCount})` : `Applicants (${appsCount})`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openCreateListingWizard(job, null)}
                      className="min-h-[48px] px-3 rounded-[14px] bg-[#D7E8FA]/60 text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5"
                    >
                      <Edit3 className="w-4 h-4" strokeWidth={2} />
                      <span>{language === 'ur' ? 'ترمیم' : 'Edit'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void runMatchingForJob(job)}
                      className="min-h-[48px] px-3 rounded-[14px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-caption font-medium"
                    >
                      {language === 'ur' ? 'مزدور تلاش' : 'Matches'}
                    </button>
                  </div>

                  {/* Secondary Lifecycle Actions */}
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-[#292D3A]/10">
                    {(job.status === 'open' || job.status === 'paused') && !expired && (
                      <button
                        type="button"
                        onClick={async () => {
                          const next = job.status === 'open' ? 'paused' : 'open';
                          await updateJobStatus(job.id, next);
                          setFeedback(
                            next === 'paused'
                              ? language === 'ur'
                                ? 'اشتہار روک دیا گیا۔'
                                : 'Listing paused.'
                              : language === 'ur'
                                ? 'اشتہار دوبارہ کھل گیا۔'
                                : 'Listing resumed.'
                          );
                        }}
                        className="min-h-[40px] px-3 rounded-full bg-[#D7E8FA]/50 text-[#292D3A] type-caption font-medium inline-flex items-center gap-1"
                      >
                        {job.status === 'open' ? (
                          <>
                            <PauseCircle className="w-4 h-4" strokeWidth={2} />
                            <span>{language === 'ur' ? 'روکیں' : 'Pause'}</span>
                          </>
                        ) : (
                          <>
                            <PlayCircle className="w-4 h-4" strokeWidth={2} />
                            <span>{language === 'ur' ? 'دوبارہ کھولیں' : 'Resume'}</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openCreateListingWizard(null, job)}
                      className="min-h-[40px] px-3 rounded-full bg-[#D7E8FA]/50 text-[#292D3A] type-caption font-medium inline-flex items-center gap-1"
                    >
                      <Copy className="w-4 h-4" strokeWidth={2} />
                      <span>{language === 'ur' ? 'دوبارہ شائع' : 'Duplicate / Repost'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedJob(job);
                        setTab('job_detail');
                      }}
                      className="min-h-[40px] px-3 rounded-full bg-[#D7E8FA]/50 text-[#292D3A] type-caption font-medium"
                    >
                      {language === 'ur' ? 'تفصیل و ڈیلز' : 'Deals & Detail'}
                    </button>

                    {job.status !== 'closed' && job.status !== 'completed' && job.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateJobStatus(job.id, 'closed');
                          void notifyApplicantsAboutListingUpdate(job, uid, 'filled');
                          setFeedback(language === 'ur' ? 'اشتہار بند کر دیا گیا۔' : 'Listing closed.');
                        }}
                        className="min-h-[40px] px-3 rounded-full bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium"
                      >
                        {language === 'ur' ? 'بند کریں' : 'Close'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ================= 5A. CREATE / EDIT LISTING WIZARD ================= */}
      {tab === 'create_listing' && (
        <CreateListingWizard
          contractorId={uid}
          contractorName={contractorProfile?.businessName || userDoc!.name}
          contractorCity={defaultCity}
          contractorProvince={defaultProvince}
          contractorCustomCity={contractorProfile?.customCity}
          contractorRating={contractorProfile?.avgRating || 0}
          contractorJobsCompleted={contractorProfile?.jobsCompleted || 0}
          activeOpenCount={activeJobs.length}
          editingJob={editingJob}
          duplicateFrom={duplicateJob}
          language={language}
          onCancel={() => {
            setEditingJob(null);
            setDuplicateJob(null);
            setTab('jobs');
          }}
          onSaved={(saved, mode) => {
            setEditingJob(null);
            setDuplicateJob(null);
            setSelectedJob(saved);
            setListingsSubTab(mode === 'draft' ? 'drafts' : 'active');
            setTab('jobs');
            setFeedback(
              mode === 'draft'
                ? language === 'ur'
                  ? 'مسودہ محفوظ ہو گیا۔'
                  : 'Draft saved.'
                : mode === 'edited'
                  ? language === 'ur'
                    ? 'اشتہار اپ ڈیٹ ہو گیا!'
                    : 'Listing updated!'
                  : saved.status === 'hidden'
                    ? language === 'ur'
                      ? 'اشتہار حفاظتی جائزے کے لیے روک لیا گیا ہے۔'
                      : 'Listing held for safety review.'
                    : language === 'ur'
                      ? 'اشتہار شائع ہو گیا اور Explore میں لائیو ہے!'
                      : 'Listing published and live in Explore!'
            );
          }}
        />
      )}

      {/* ================= 5C. LISTING APPLICANTS ================= */}
      {tab === 'listing_applicants' && selectedJob && (
        <ApplicantsView
          job={selectedJob}
          applications={jobApplications}
          language={language}
          onMessageApplicant={async (app) => {
            if (app.conversationId) {
              setActiveConvId(app.conversationId);
              setTab('messages');
              return;
            }
            const conv = await getOrCreateMarketplaceConversation({
              job: selectedJob,
              workerId: app.workerId,
              workerName: app.workerName,
            });
            setActiveConvId(conv.id);
            setTab('messages');
          }}
          onSendOffer={(app) => void handleSendOfferToApplicant(app)}
        />
      )}

      {/* ================= 5D. REAL-TIME MESSAGES ================= */}
      {tab === 'messages' && (
        <MessagingCenter
          currentUid={uid}
          currentName={contractorProfile?.businessName || userDoc!.name}
          currentPhone={userDoc?.phone || ''}
          role="contractor"
          language={language}
          conversations={conversations}
          initialConversationId={activeConvId}
          onClearInitialConversation={() => setActiveConvId(null)}
          onSendOfferFromChat={(conv) => void handleSendOfferFromConversation(conv)}
          onFeedback={setFeedback}
        />
      )}

      {/* ================= 5B. JOB DETAIL ================= */}
      {tab === 'job_detail' && selectedJob && (
        <div className="space-y-5 animate-card-in">
          <div className="bg-white rounded-[20px] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <StatusChip status={selectedJob.status} language={language} />
                <h3 className="type-title text-[#292D3A] pt-1">
                  {getSkillLabel(selectedJob.skill, language)}
                </h3>
                <p className="type-caption text-[#292D3A]/65 tabular-nums">
                  {selectedJob.address
                    ? `${selectedJob.address}, `
                    : selectedJob.localityHint
                      ? `${selectedJob.localityHint}, `
                      : ''}
                  {getLocalizedCityName(selectedJob.city, language, selectedJob.province)} · {selectedJob.date} ·{' '}
                  {selectedJob.startTime}
                </p>
              </div>
              <div className="type-title text-[#3B1EFF] tabular-nums shrink-0">
                {formatWage(selectedJob.offeredWage, language)}
              </div>
            </div>

            {/* Segmented Headcount Progress Bar */}
            <div className="space-y-2 p-4 rounded-[16px] bg-[#D7E8FA]/45">
              <div className="flex items-center justify-between type-caption font-medium text-[#292D3A] tabular-nums">
                <span>
                  {selectedJob.filledCount || 0} {language === 'ur' ? 'از' : 'of'} {selectedJob.headcount}{' '}
                  {language === 'ur' ? 'مزدور پکے ہو گئے' : 'workers confirmed'}
                </span>
              </div>
              <SegmentedFillBar filled={selectedJob.filledCount || 0} total={selectedJob.headcount} />
            </div>

            {selectedJob.status !== 'completed' && selectedJob.status !== 'cancelled' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic([24, 30, 36]);
                    await updateJobStatus(selectedJob.id, 'completed');
                    for (const d of jobDeals) {
                      if (d.status === 'confirmed' || d.status === 'in_progress') {
                        await updateDealStatus(d.id, 'completed');
                      }
                    }
                  }}
                  className="min-h-[64px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <CheckCircle2 className="w-5 h-5" strokeWidth={2} />
                  <span>{language === 'ur' ? 'کام مکمل کریں' : 'Mark Complete'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void updateJobStatus(selectedJob.id, 'cancelled')}
                  className="min-h-[64px] rounded-[16px] bg-white border border-[#E5484D]/40 text-[#E5484D] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <XCircle className="w-5 h-5" strokeWidth={2} />
                  <span>{language === 'ur' ? 'منسوخ کریں' : 'Cancel Job'}</span>
                </button>
              </div>
            )}
          </div>

          <h3 className="type-heading text-[#292D3A]">
            {language === 'ur' ? 'پکے مزدور' : 'Confirmed Workers'}
          </h3>

          {jobDeals.length === 0 ? (
            <EmptyState
              title={language === 'ur' ? 'ابھی کوئی ڈیل پکی نہیں ہوئی' : 'No confirmed deals yet'}
              actionLabel={language === 'ur' ? 'مزدور تلاش کریں' : 'Find Matches'}
              onAction={() => void runMatchingForJob(selectedJob)}
            />
          ) : (
            jobDeals.map((deal) => (
              <div key={deal.id} className="bg-white rounded-[20px] p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarInitials name={deal.workerName} />
                    <div className="min-w-0">
                      <div className="type-heading text-[#292D3A] truncate">{deal.workerName}</div>
                      <div className="type-caption text-[#292D3A]/65 tabular-nums">
                        {deal.date} · {deal.startTime}
                      </div>
                    </div>
                  </div>
                  <div className="text-end shrink-0 space-y-1">
                    <div className="type-heading text-[#292D3A] tabular-nums">
                      {formatWage(deal.finalWage, language)}
                    </div>
                    <StatusChip status={deal.status} language={language} />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#292D3A]/10">
                  <a
                    href={`tel:${encodeURIComponent(userDoc?.phone || '')}`}
                    className="min-h-[52px] px-3 rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <Phone className="w-4 h-4 text-[#3B1EFF]" strokeWidth={2} />
                    <span>{language === 'ur' ? 'کال' : 'Call'}</span>
                  </a>
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(
                      `${deal.address || deal.localityHint || ''} ${deal.city}, Pakistan`.trim()
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[52px] px-3 rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <Navigation className="w-4 h-4 text-[#3B1EFF]" strokeWidth={2} />
                    <span>{language === 'ur' ? 'راستہ' : 'Directions'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setModalState({ mode: 'rating', deal })}
                    className="min-h-[52px] px-3 rounded-[16px] bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <Star className="w-4 h-4" strokeWidth={2} />
                    <span>{language === 'ur' ? 'ریٹنگ' : 'Rate'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalState({ mode: 'dispute', deal })}
                    className="min-h-[52px] px-3 rounded-[16px] bg-white border border-[#E5484D]/35 text-[#E5484D] type-caption font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <AlertTriangle className="w-4 h-4" strokeWidth={2} />
                    <span>{t('problemBtn', language)}</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ================= 6. WORKERS DIRECTORY ================= */}
      {tab === 'workers' && (() => {
        const defaultNorm = normalizeCityValue(defaultCity, defaultProvince);
        const filteredWorkers = allWorkers
          .filter((w) => {
            if (onlyAvailableWorkers && !w.isAvailable) return false;
            const wCityNorm = normalizeCityValue(w.city, w.province, w.customCity);
            if (workerFilterCity.city) {
              const targetNorm = normalizeCityValue(workerFilterCity.city, workerFilterCity.province);
              const matchesHome = wCityNorm.cityId === targetNorm.cityId;
              const matchesWilling =
                w.willingToWorkIn?.scope === 'pakistan' ||
                (w.willingToWorkIn?.scope === 'province' && wCityNorm.province === targetNorm.province) ||
                (w.willingToWorkIn?.cities || []).some(
                  (c) => normalizeCityValue(c, wCityNorm.province).cityId === targetNorm.cityId
                );
              if (!matchesHome && !matchesWilling) return false;
            }
            if (workerFilterProvince && wCityNorm.province !== workerFilterProvince) return false;
            const q = workerSearch.trim().toLowerCase();
            if (!q) return true;
            const cityUr = getLocalizedCityName(w.city, 'ur', wCityNorm.province).toLowerCase();
            return (
              w.displayName.toLowerCase().includes(q) ||
              (w.localityHint || '').toLowerCase().includes(q) ||
              w.city.toLowerCase().includes(q) ||
              cityUr.includes(q) ||
              w.skills.some(
                (s) =>
                  s.toLowerCase().includes(q) ||
                  getSkillLabel(s, 'ur').toLowerCase().includes(q) ||
                  getSkillLabel(s, 'en').toLowerCase().includes(q)
              ) ||
              (w.customSkills || []).some((cs) => cs.text.toLowerCase().includes(q))
            );
          })
          .sort((a, b) => {
            const rank = (w: PublicWorkerCard) => {
              const wn = normalizeCityValue(w.city, w.province, w.customCity);
              if (wn.cityId === defaultNorm.cityId) return 0;
              if (
                w.willingToWorkIn?.scope === 'pakistan' ||
                (w.willingToWorkIn?.cities || []).some(
                  (c) => normalizeCityValue(c, wn.province).cityId === defaultNorm.cityId
                )
              )
                return 1;
              if (wn.province === defaultNorm.province) return 2;
              return 3;
            };
            const rDiff = rank(a) - rank(b);
            if (rDiff !== 0) return rDiff;
            return (b.avgRating || 0) - (a.avgRating || 0);
          });

        return (
          <div className="space-y-4 animate-card-in">
            {/* Search, City / Province & Availability Filter */}
            <div className="bg-white rounded-[20px] p-4 space-y-3">
              <VoiceInput
                id="contractor-worker-search"
                variant="light"
                value={workerSearch}
                onChange={setWorkerSearch}
                language={language}
                promptText={
                  language === 'ur'
                    ? 'نام، ہنر یا شہر کا نام بولیں یا لکھیں'
                    : 'Speak or type worker name, skill, or city'
                }
                placeholder={
                  language === 'ur'
                    ? 'مزدور تلاش کریں (نام، ہنر، شہر)...'
                    : 'Search workers by name, skill, or city...'
                }
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <CityPickerField
                  value={workerFilterCity}
                  onChange={setWorkerFilterCity}
                  language={language}
                  allowAllPakistan
                  variant="white"
                />
                <select
                  value={workerFilterProvince}
                  onChange={(e) => setWorkerFilterProvince((e.target.value || '') as '' | ProvinceId)}
                  className="w-full min-h-[56px] px-4 rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-caption font-medium focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
                >
                  <option value="">{language === 'ur' ? 'تمام صوبے / علاقے' : 'All Provinces / Regions'}</option>
                  {PROVINCES.map((p) => (
                    <option key={p.id} value={p.id}>
                      {language === 'ur' ? p.ur : p.en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOnlyAvailableWorkers((v) => !v)}
                  className={`min-h-[40px] px-3.5 rounded-full type-caption font-medium transition-colors ${
                    onlyAvailableWorkers ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#D7E8FA]/60 text-[#292D3A]'
                  }`}
                >
                  {language === 'ur' ? 'صرف دستیاب' : 'Available now'}
                </button>
                {(workerFilterCity.city || workerFilterProvince || onlyAvailableWorkers || workerSearch) && (
                  <button
                    type="button"
                    onClick={() => {
                      setWorkerFilterCity({ city: '' });
                      setWorkerFilterProvince('');
                      setOnlyAvailableWorkers(false);
                      setWorkerSearch('');
                    }}
                    className="min-h-[40px] px-3.5 rounded-full bg-white border border-[#292D3A]/15 text-[#292D3A]/75 type-caption font-medium"
                  >
                    {t('clearFilters', language)}
                  </button>
                )}
                <span className="type-caption text-[#292D3A]/60 ms-auto tabular-nums">
                  {filteredWorkers.length} {language === 'ur' ? 'مزدور' : 'workers'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredWorkers.map((w) => (
                <div key={w.uid} className="bg-white rounded-[20px] p-5 space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <AvatarInitials name={w.displayName} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="type-heading text-[#292D3A] truncate">{w.displayName}</h3>
                          <span className="inline-flex items-center gap-1 type-caption font-medium text-[#292D3A] tabular-nums shrink-0">
                            <Star className="w-4 h-4 fill-[#5DF9C0] text-[#292D3A]" strokeWidth={1.8} />
                            {w.ratingCount > 0 ? w.avgRating.toFixed(1) : language === 'ur' ? 'نیا' : 'New'}
                          </span>
                        </div>
                        <div className="type-caption text-[#292D3A]/65 flex items-center gap-1 truncate">
                          <MapPin className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                          <span>
                            {w.localityHint ? `${w.localityHint}, ` : ''}
                            {getLocalizedCityName(w.city, language, w.province)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                          w.isAvailable ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#292D3A]/10 text-[#292D3A]/65'
                        }`}
                      >
                        {w.isAvailable
                          ? language === 'ur'
                            ? 'دستیاب'
                            : 'Available'
                          : language === 'ur'
                            ? 'مصروف'
                            : 'Busy'}
                      </span>
                      <SkillBadgeList
                        skills={w.skills}
                        customSkills={w.customSkills}
                        language={language}
                        compact
                      />
                    </div>

                    <div className="type-caption text-[#292D3A]/65 tabular-nums">
                      {w.experienceYears}y exp · {w.jobsCompleted} jobs ·{' '}
                      {w.jobsCompleted ? `${w.completionRate}%` : language === 'ur' ? 'نیا رکن' : 'New'}
                    </div>
                  </div>

                  {/* Direct Message / DM & Proposal / Offer Actions */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#292D3A]/10">
                    <button
                      type="button"
                      onClick={() => openDirectWorkerModal(w, 'dm')}
                      className="min-h-[48px] px-3 rounded-[14px] bg-[#D7E8FA] text-[#3B1EFF] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <MessageCircle className="w-4 h-4" strokeWidth={2} />
                      <span>{language === 'ur' ? 'پیغام بھیجیں' : 'Message / DM'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openDirectWorkerModal(w, 'offer')}
                      className="min-h-[48px] px-3 rounded-[14px] bg-[#5DF9C0] text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <Send className="w-4 h-4" strokeWidth={2} />
                      <span>{language === 'ur' ? 'آفر بھیجیں' : 'Send Offer'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* ================= 7. REPORTS / HISTORY + COST SAVED ================= */}
      {tab === 'history' && (
        <div className="space-y-5 animate-card-in">
          <div className="bg-[#292D3A] text-white rounded-[28px] p-6 space-y-5">
            <h3 className="type-heading text-white">
              {language === 'ur' ? 'بچت اور کارکردگی' : 'Cost & Time Saved'}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white/8 rounded-[16px] p-4">
                <div className="type-heading text-[#5DF9C0] tabular-nums">
                  {formatWage(totalSpent, language)}
                </div>
                <div className="type-caption text-white/65 mt-0.5">
                  {language === 'ur' ? 'کل ادائیگی' : 'Total Spent'}
                </div>
              </div>
              <div className="bg-white/8 rounded-[16px] p-4">
                <div className="type-heading text-white tabular-nums">
                  {avgFillMins > 0 ? `${avgFillMins}m` : '—'}
                </div>
                <div className="type-caption text-white/65 mt-0.5">
                  {language === 'ur' ? 'اوسط وقت' : 'Avg Fill Time'}
                </div>
              </div>
              <div className="bg-white/8 rounded-[16px] p-4">
                <div className="type-heading text-white tabular-nums">{callsAvoided}</div>
                <div className="type-caption text-white/65 mt-0.5">
                  {language === 'ur' ? 'بچائے کالز' : 'Calls Avoided'}
                </div>
              </div>
              <div className="bg-white/8 rounded-[16px] p-4">
                <div className="type-heading text-white tabular-nums">{completedDealsCount}</div>
                <div className="type-caption text-white/65 mt-0.5">
                  {language === 'ur' ? 'پکی ڈیلز' : 'Deals Locked'}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="type-heading text-[#292D3A]">
              {language === 'ur' ? 'گزشتہ ڈیلز' : 'Deal History'}
            </h3>
            {deals.length === 0 ? (
              <EmptyState
                title={language === 'ur' ? 'ابھی کوئی مکمل ڈیل نہیں' : 'No deals recorded yet'}
                actionLabel={t('postJobVoice', language)}
                onAction={openNewVoiceJob}
              />
            ) : (
              deals.map((d) => (
                <div key={d.id} className="bg-white rounded-[20px] p-5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarInitials name={d.workerName} size="sm" />
                    <div className="min-w-0">
                      <div className="type-body font-medium text-[#292D3A] truncate">{d.workerName}</div>
                      <div className="type-caption text-[#292D3A]/65 truncate tabular-nums">
                        {getSkillLabel(d.skill, language)} ·{' '}
                        {d.localityHint ? `${d.localityHint}, ` : ''}
                        {getLocalizedCityName(d.city, language, d.province)} · {d.date}
                      </div>
                    </div>
                  </div>
                  <div className="text-end shrink-0 space-y-1">
                    <div className="type-heading text-[#292D3A] tabular-nums">
                      {formatWage(d.finalWage, language)}
                    </div>
                    <button
                      type="button"
                      onClick={() => setModalState({ mode: 'rating', deal: d })}
                      className="type-caption font-medium text-[#3B1EFF] hover:underline"
                    >
                      {language === 'ur' ? 'ریٹنگ دیں' : 'Rate'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Fixed 5-Item Contractor Bottom Navigation: Home, Listings, Messages, Workers, History */}
      <nav
        aria-label="Contractor navigation"
        className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#292D3A]/10 shadow-sheet pb-safe"
      >
        <div className="max-w-4xl mx-auto grid grid-cols-5 h-[72px] px-1.5 items-center">
          {(
            [
              { id: 'home', icon: Home, label: language === 'ur' ? 'ہوم' : 'Home', badge: 0 },
              { id: 'jobs', icon: ClipboardList, label: language === 'ur' ? 'اشتہارات' : 'Listings', badge: 0 },
              {
                id: 'messages',
                icon: MessageCircle,
                label: language === 'ur' ? 'پیغامات' : 'Messages',
                badge: unreadMessagesCount,
              },
              { id: 'workers', icon: Users, label: language === 'ur' ? 'مزدور' : 'Workers', badge: 0 },
              { id: 'history', icon: BarChart3, label: language === 'ur' ? 'ہسٹری' : 'History', badge: 0 },
            ] as const
          ).map((item) => {
            const active =
              tab === item.id ||
              (item.id === 'home' && tab === 'post_job') ||
              (item.id === 'jobs' &&
                (tab === 'job_detail' ||
                  tab === 'matches' ||
                  tab === 'negotiation' ||
                  tab === 'create_listing' ||
                  tab === 'listing_applicants'));
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'workers') void refreshWorkersDirectory();
                  setTab(item.id);
                }}
                className="flex flex-col items-center justify-center gap-1 min-h-[56px] active:scale-[0.98] transition-transform"
              >
                <div
                  className={`relative px-3 py-1.5 rounded-full transition-colors ${
                    active ? 'bg-[#3B1EFF]/10 text-[#3B1EFF]' : 'text-[#292D3A]/65'
                  }`}
                >
                  <Icon className="w-5 h-5" strokeWidth={2} />
                  {item.badge > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#5DF9C0] text-[#292D3A] text-[11px] font-medium tabular-nums flex items-center justify-center">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[11px] font-medium whitespace-nowrap ${
                    active ? 'text-[#3B1EFF]' : 'text-[#292D3A]/65'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {modalState && (
        <RatingDisputeModal
          mode={modalState.mode}
          deal={modalState.deal}
          currentUid={uid}
          currentRole="contractor"
          language={language}
          onClose={() => setModalState(null)}
          onComplete={() => {}}
        />
      )}

      {/* Direct Message / Proposal / Offer BottomSheet for Workers */}
      <BottomSheet
        open={Boolean(directTarget)}
        onClose={() => {
          if (!directBusy) setDirectTarget(null);
        }}
        title={
          directTarget
            ? directTarget.mode === 'dm'
              ? language === 'ur'
                ? `${directTarget.worker.displayName} کو پیغام / تجویز`
                : `Message / Proposal to ${directTarget.worker.displayName}`
              : language === 'ur'
                ? `${directTarget.worker.displayName} کو کام کی آفر`
                : `Send Offer to ${directTarget.worker.displayName}`
            : ''
        }
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={directBusy}
              onClick={() => setDirectTarget(null)}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'منسوخ' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={directBusy}
              onClick={() => void handleSubmitDirectWorkerAction()}
              className={`min-h-[54px] rounded-[16px] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-50 ${
                directTarget?.mode === 'offer'
                  ? 'bg-[#5DF9C0] text-[#292D3A]'
                  : 'bg-[#3B1EFF] text-white'
              }`}
            >
              {directBusy ? (
                <Soundbars mode="loading" tone={directTarget?.mode === 'offer' ? 'charcoal' : 'white'} size="sm" />
              ) : directTarget?.mode === 'offer' ? (
                <Send className="w-5 h-5" strokeWidth={2} />
              ) : (
                <MessageCircle className="w-5 h-5" strokeWidth={2} />
              )}
              <span>
                {directTarget?.mode === 'offer'
                  ? language === 'ur'
                    ? 'آفر اور مذاکرات شروع'
                    : 'Send Offer & Negotiate'
                  : language === 'ur'
                    ? 'پیغام بھیجیں'
                    : 'Send Message'}
              </span>
            </button>
          </div>
        }
      >
        {directTarget && (
          <div className="space-y-4">
            {/* Switch between DM / Proposal and Formal Offer */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[16px] bg-[#D7E8FA]/50">
              <button
                type="button"
                onClick={() => setDirectTarget((p) => (p ? { ...p, mode: 'dm' } : p))}
                className={`min-h-[44px] rounded-[12px] type-caption font-medium transition-all ${
                  directTarget.mode === 'dm' ? 'bg-white text-[#3B1EFF] shadow-sm' : 'text-[#292D3A]/65'
                }`}
              >
                {language === 'ur' ? 'براہِ راست پیغام (DM)' : 'Direct Message / DM'}
              </button>
              <button
                type="button"
                onClick={() => setDirectTarget((p) => (p ? { ...p, mode: 'offer' } : p))}
                className={`min-h-[44px] rounded-[12px] type-caption font-medium transition-all ${
                  directTarget.mode === 'offer' ? 'bg-white text-[#292D3A] shadow-sm' : 'text-[#292D3A]/65'
                }`}
              >
                {language === 'ur' ? 'باقاعدہ آفر / ڈیل' : 'Formal Offer / Deal'}
              </button>
            </div>

            {/* Pick an existing active listing OR custom proposal */}
            <div className="space-y-2">
              <label className="type-caption font-medium text-[#292D3A] block">
                {language === 'ur' ? 'کس کام کے لیے؟' : 'Select Listing or Custom Proposal'}
              </label>
              <select
                value={directJobChoice}
                onChange={(e) => {
                  const val = e.target.value;
                  setDirectJobChoice(val);
                  const found = jobs.find((j) => j.id === val);
                  if (found) {
                    const ci = normalizeCityValue(found.city, found.province, found.customCity);
                    setDirectSkill(found.skill);
                    setDirectCustomSkills(found.customSkills || []);
                    setDirectCityVal({
                      city: ci.city,
                      cityId: ci.cityId,
                      province: ci.province,
                      customCity: ci.customCity,
                    });
                    setDirectAddrVal({
                      address: found.address || '',
                      localityHint: found.localityHint || '',
                      coords: null,
                    });
                    setDirectWage(found.offeredWage);
                    setDirectDate(found.date);
                  }
                }}
                className="w-full min-h-[52px] px-4 rounded-[14px] bg-[#D7E8FA]/45 text-[#292D3A] type-caption font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
              >
                {activeJobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title || getSkillLabel(j.skill, language)} — {getLocalizedCityName(j.city, language, j.province)} (
                    {formatWage(j.offeredWage, language)})
                  </option>
                ))}
                <option value="custom">
                  {language === 'ur' ? '+ نئی براہِ راست تجویز بنائیں' : '+ New Custom Proposal'}
                </option>
              </select>
            </div>

            {directJobChoice === 'custom' && (
              <div className="space-y-3 p-3.5 rounded-[16px] bg-[#D7E8FA]/30">
                <SkillPicker
                  label={language === 'ur' ? 'ہنر' : 'Skill'}
                  mode="single"
                  selectedSkills={[directSkill]}
                  onChangeSkills={(next) => setDirectSkill(next[0] || 'mason')}
                  customSkills={directCustomSkills}
                  onChangeCustomSkills={setDirectCustomSkills}
                  maxCustom={2}
                  language={language}
                />

                <CityPickerField
                  label={t('city', language)}
                  required
                  value={directCityVal}
                  onChange={setDirectCityVal}
                  language={language}
                  variant="white"
                />

                <AddressField
                  id="direct-proposal-address"
                  city={directCityVal.city}
                  variant="white"
                  value={directAddrVal}
                  onChange={setDirectAddrVal}
                  language={language}
                  showGeolocation={false}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="type-caption text-[#292D3A]/75 block">
                      {language === 'ur' ? 'تاریخ' : 'Start Date'}
                    </label>
                    <input
                      type="date"
                      value={directDate}
                      onChange={(e) => setDirectDate(e.target.value)}
                      className="w-full min-h-[52px] px-3 rounded-[14px] bg-white border border-[#292D3A]/15 type-caption tabular-nums"
                    />
                  </div>
                  <VoiceInput
                    id="direct-proposal-wage"
                    variant="white"
                    voiceMode="number"
                    dir="ltr"
                    label={language === 'ur' ? 'روزانہ اجرت (PKR)' : 'Daily Wage (PKR)'}
                    value={directWage ? String(directWage) : ''}
                    onChange={(v) => {
                      const digits = v.replace(/[^\d]/g, '');
                      setDirectWage(digits ? Math.min(30000, Number(digits)) : 0);
                    }}
                    language={language}
                    placeholder="3200"
                  />
                </div>
              </div>
            )}

            {/* Quick DM chips */}
            <div className="flex flex-wrap gap-2">
              {[
                {
                  ur: 'السلام علیکم، کیا آپ کل کام کے لیے دستیاب ہیں؟',
                  en: 'Assalam-o-Alaikum, are you available tomorrow?',
                },
                {
                  ur: 'ہمیں فوری کاریگر کی ضرورت ہے، تفصیل پر بات کریں۔',
                  en: 'We need a skilled worker urgently — let us discuss.',
                },
              ].map((chip, idx) => {
                const txt = language === 'ur' ? chip.ur : chip.en;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setDirectMessage(txt)}
                    className={`px-3 py-2 rounded-[12px] type-caption text-start transition-colors ${
                      directMessage === txt
                        ? 'bg-[#3B1EFF] text-white'
                        : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                    }`}
                  >
                    {txt}
                  </button>
                );
              })}
            </div>

            <VoiceTextarea
              id="direct-worker-message"
              rows={3}
              maxLength={500}
              value={directMessage}
              onChange={setDirectMessage}
              language={language}
              speechLanguage="ur"
              label={
                directTarget.mode === 'offer'
                  ? language === 'ur'
                    ? 'آفر کے ساتھ پیغام (اختیاری)'
                    : 'Note with Offer (optional)'
                  : language === 'ur'
                    ? 'آپ کا پیغام / تجویز'
                    : 'Your Message / Proposal'
              }
              promptText={
                language === 'ur'
                  ? 'مزدور کے لیے کام کی تجویز بولیں یا لکھیں'
                  : 'Speak or write your proposal to the worker'
              }
              placeholder={
                language === 'ur'
                  ? 'مزدور کو کام کی تفصیل یا وقت بتائیں...'
                  : 'Tell the worker about the work, timing, or pay...'
              }
            />
          </div>
        )}
      </BottomSheet>

      {/* Contractor Profile Edit BottomSheet */}
      <BottomSheet
        open={profileEditOpen}
        onClose={() => {
          if (!savingContractorProfile) setProfileEditOpen(false);
        }}
        title={language === 'ur' ? 'ٹھیکیدار پروفائل' : 'Contractor Profile'}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={savingContractorProfile}
              onClick={() => setProfileEditOpen(false)}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium"
            >
              {t('cancel', language)}
            </button>
            <button
              type="button"
              disabled={savingContractorProfile}
              onClick={() => void handleSaveContractorProfile()}
              className="min-h-[54px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {savingContractorProfile ? (
                <Soundbars mode="loading" tone="white" size="sm" />
              ) : (
                <CheckCircle2 className="w-5 h-5" />
              )}
              <span>{t('confirm', language)}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <VoiceInput
            id="contractor-profile-biz"
            label={t('businessName', language)}
            value={profileBizName}
            onChange={setProfileBizName}
            language={language}
            maxLength={120}
          />

          <CityPickerField
            label={t('city', language)}
            required
            value={profileCityVal}
            onChange={setProfileCityVal}
            language={language}
          />

          <AddressField
            id="contractor-profile-address"
            city={profileCityVal.city}
            value={profileAddrVal}
            onChange={setProfileAddrVal}
            language={language}
            showGeolocation
          />

          <button
            type="button"
            role="switch"
            aria-checked={profileShowFullAddress}
            onClick={() => setProfileShowFullAddress((v) => !v)}
            className="w-full min-h-[52px] px-4 py-2.5 rounded-[16px] bg-[#D7E8FA]/35 flex items-center justify-between gap-3 text-start"
          >
            <span className="type-caption font-medium text-[#292D3A]">
              {t('showMyAddress', language)}
            </span>
            <span
              className={`px-3 py-1 rounded-full text-[12px] font-medium shrink-0 ${
                profileShowFullAddress ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#292D3A]/15 text-[#292D3A]/70'
              }`}
            >
              {profileShowFullAddress ? (language === 'ur' ? 'آن' : 'On') : language === 'ur' ? 'بند' : 'Off'}
            </span>
          </button>

          <SkillPicker
            label={language === 'ur' ? 'عام درکار ہنر (اختیاری)' : 'Usual Trades Needed (optional)'}
            mode="multiple"
            selectedSkills={profileCoreSkill}
            onChangeSkills={setProfileCoreSkill}
            customSkills={profileCustomSkills}
            onChangeCustomSkills={setProfileCustomSkills}
            maxCustom={3}
            language={language}
          />
        </div>
      </BottomSheet>
    </div>
  );
};
