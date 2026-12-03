import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  ClipboardList,
  Compass,
  Home,
  Inbox,
  MapPin,
  MessageCircle,
  Mic,
  Minus,
  Navigation,
  Phone,
  Plus,
  Star,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext.tsx';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { apiFetch } from '../lib/api.ts';
import {
  markNotificationRead,
  saveWorkerProfileAndDirectory,
  toggleSavedJobBookmark,
  toggleWorkerAvailability,
  updateDealStatus,
  updateOfferStatus,
} from '../lib/firestoreData.ts';
import { speakText } from '../lib/voice.ts';
import {
  CITIES,
  getSkillLabel,
  PAKISTAN_AREAS,
  SKILL_TAXONOMY,
  type SkillId,
} from '../../shared/taxonomy.ts';
import { t } from '../../shared/i18n.ts';
import type {
  ApplicationDoc,
  ConversationDoc,
  DealDoc,
  JobDoc,
  NotificationDoc,
  OfferDoc,
  SavedJobDoc,
} from '../../shared/types.ts';
import { SpeakButton } from './SpeakButton.tsx';
import { type TranscriptLine, VoiceConsole } from './VoiceConsole.tsx';
import { NegotiationView } from './NegotiationView.tsx';
import { RatingDisputeModal } from './RatingDisputeModal.tsx';
import { ExploreFeed } from './marketplace/ExploreFeed.tsx';
import { JobDetailView } from './marketplace/JobDetailView.tsx';
import { MessagingCenter } from './marketplace/MessagingCenter.tsx';
import {
  AvatarInitials,
  EmptyState,
  formatWage,
  Soundbars,
  StatusChip,
  ToastBanner,
  triggerHaptic,
} from './ui/DesignSystem.tsx';

type WorkerTab =
  | 'home'
  | 'explore'
  | 'explore_detail'
  | 'messages'
  | 'onboarding'
  | 'offers'
  | 'negotiation'
  | 'jobs'
  | 'profile';

interface WorkerDraft {
  displayName?: string;
  skills: SkillId[];
  experienceYears?: number;
  area?: string;
  city?: 'Karachi' | 'Lahore';
  wageMin?: number;
  wageMax?: number;
  availability: string[];
  confirmed?: boolean;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const WorkerPortal: React.FC = () => {
  const { userDoc, workerProfile, language } = useAuth();
  const uid = userDoc!.uid;

  const [tab, setTab] = useState<WorkerTab>(workerProfile ? 'home' : 'onboarding');
  const [offers, setOffers] = useState<OfferDoc[]>([]);
  const [deals, setDeals] = useState<DealDoc[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [applications, setApplications] = useState<ApplicationDoc[]>([]);
  const [localDemoApps, setLocalDemoApps] = useState<ApplicationDoc[]>([]);
  const [conversations, setConversations] = useState<ConversationDoc[]>([]);
  const [localDemoConvs, setLocalDemoConvs] = useState<ConversationDoc[]>([]);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());
  const [selectedExploreJob, setSelectedExploreJob] = useState<(JobDoc & { demoImages?: string[] }) | null>(null);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [activeOffer, setActiveOffer] = useState<OfferDoc | null>(null);
  const [modalState, setModalState] = useState<{ mode: 'rating' | 'dispute'; deal: DealDoc } | null>(null);

  // Onboarding / Profile editor state (unchanged)
  const [showTapForm, setShowTapForm] = useState(false);
  const [draft, setDraft] = useState<WorkerDraft>({
    displayName: workerProfile?.displayName || userDoc?.name || '',
    skills: workerProfile?.skills || [],
    experienceYears: workerProfile?.experienceYears,
    area: workerProfile?.area || '',
    city: workerProfile?.city || 'Karachi',
    wageMin: workerProfile?.wageMin,
    wageMax: workerProfile?.wageMax,
    availability: workerProfile?.availability || ['daily'],
  });
  const [onboardingTranscripts, setOnboardingTranscripts] = useState<TranscriptLine[]>([]);
  const [onboardingPromptUr, setOnboardingPromptUr] = useState(
    `السلام علیکم ${userDoc?.name || ''}! اپنا پروفائل بنانے کے لیے بولیں: آپ کیا کام کرتے ہیں (مثلاً راج مستری، پینٹر، بجلی والا)، کتنے سال کا تجربہ ہے، کس علاقے میں رہتے ہیں، اور روزانہ دیہاڑی کتنی لیتے ہیں؟`
  );
  const [onboardingPromptEn, setOnboardingPromptEn] = useState(
    `Assalam-o-Alaikum ${userDoc?.name || ''}! Speak to build your profile: your skills (e.g. mason, painter, electrician), years of experience, area/city, and expected daily wage.`
  );
  const [agentBusy, setAgentBusy] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [feedback, setFeedback] = useState('');

  // Keep draft synced if workerProfile loads later (unchanged)
  useEffect(() => {
    if (workerProfile) {
      setDraft({
        displayName: workerProfile.displayName,
        skills: workerProfile.skills,
        experienceYears: workerProfile.experienceYears,
        area: workerProfile.area,
        city: workerProfile.city,
        wageMin: workerProfile.wageMin,
        wageMax: workerProfile.wageMax,
        availability: workerProfile.availability,
      });
      if (tab === 'onboarding' && onboardingTranscripts.length === 0) {
        setTab('home');
      }
    }
  }, [workerProfile?.uid]);

  // Live Firestore listeners for worker's offers, deals, notifications (unchanged)
  useEffect(() => {
    const qOffers = query(collection(db, 'offers'), where('workerId', '==', uid));
    const unsubOffers = onSnapshot(
      qOffers,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<OfferDoc, 'id'>) }))
          .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
        setOffers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'offers')
    );

    const qDeals = query(collection(db, 'deals'), where('workerId', '==', uid));
    const unsubDeals = onSnapshot(
      qDeals,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DealDoc, 'id'>) }));
        setDeals(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'deals')
    );

    const qNotifs = query(collection(db, 'notifications'), where('toUid', '==', uid));
    const unsubNotifs = onSnapshot(
      qNotifs,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationDoc, 'id'>) }));
        setNotifications(list);
        const unspoken = list.find((n) => !n.read && !n.ttsSpoken);
        if (unspoken) {
          speakText(language === 'ur' ? unspoken.messageUr : unspoken.messageEn, language);
          void markNotificationRead(unspoken.id, true);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    const qApps = query(collection(db, 'applications'), where('workerId', '==', uid));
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

    const qSaved = query(collection(db, 'savedJobs'), where('workerId', '==', uid));
    const unsubSaved = onSnapshot(
      qSaved,
      (snap) => {
        const ids = new Set<string>();
        snap.docs.forEach((d) => {
          const data = d.data() as SavedJobDoc;
          if (data.jobId) ids.add(data.jobId);
        });
        setSavedJobIds(ids);
      },
      () => {}
    );

    return () => {
      unsubOffers();
      unsubDeals();
      unsubNotifs();
      unsubApps();
      unsubConvs();
      unsubSaved();
    };
  }, [uid]);

  const persistDraftToFirestore = async (target: WorkerDraft) => {
    if (!target.skills.length || !target.area || !target.wageMin) {
      setFeedback(
        language === 'ur'
          ? 'کم از کم ایک ہنر، علاقہ اور کم از کم دیہاڑی درج کریں۔'
          : 'Please provide at least one skill, area, and minimum daily wage.'
      );
      return;
    }
    setSavingProfile(true);
    setFeedback('');
    try {
      await saveWorkerProfileAndDirectory({
        uid,
        displayName: target.displayName || userDoc!.name,
        skills: target.skills,
        experienceYears: target.experienceYears ?? 1,
        area: target.area,
        city: target.city || 'Karachi',
        wageMin: target.wageMin,
        wageMax: Math.max(target.wageMin, target.wageMax || target.wageMin + 500),
        availability: target.availability.length ? target.availability : ['daily'],
        bookedDates: workerProfile?.bookedDates || [],
        avgRating: workerProfile?.avgRating || 0,
        ratingCount: workerProfile?.ratingCount || 0,
        jobsCompleted: workerProfile?.jobsCompleted || 0,
        completionRate: workerProfile?.completionRate || 0,
        noShows: workerProfile?.noShows || 0,
        isAvailable: workerProfile?.isAvailable ?? true,
        flagged: workerProfile?.flagged || false,
        introTranscript: onboardingTranscripts
          .filter((l) => l.speaker === 'user')
          .map((l) => l.textUr)
          .join(' ')
          .slice(0, 480),
      });
      triggerHaptic([24, 30, 36]);
      const savedUr = 'شاباش! آپ کی پروفائل محفوظ ہو گئی ہے۔ اب آپ کو کام کے آفرز مل سکیں گے۔';
      const savedEn = 'Your worker profile is saved! You can now receive matched job offers.';
      speakText(language === 'ur' ? savedUr : savedEn, language);
      setFeedback(language === 'ur' ? savedUr : savedEn);
      setTab('home');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleOnboardingUtterance = async (text: string) => {
    setAgentBusy(true);
    setFeedback('');
    setOnboardingTranscripts((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, speaker: 'user', textUr: text, textEn: text },
    ]);

    try {
      const res = await apiFetch<{
        draft: WorkerDraft;
        missingFields: string[];
        readyForConfirmation: boolean;
        confirmed: boolean;
        replyUr: string;
        replyEn: string;
      }>('/api/agents/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          transcript: text,
          currentDraft: draft,
          workerName: userDoc!.name,
          language,
        }),
      });

      setDraft(res.draft);
      setOnboardingPromptUr(res.replyUr);
      setOnboardingPromptEn(res.replyEn);
      setOnboardingTranscripts((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, speaker: 'agent', textUr: res.replyUr, textEn: res.replyEn },
      ]);

      if (res.confirmed) {
        await persistDraftToFirestore(res.draft);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Voice agent error');
    } finally {
      setAgentBusy(false);
    }
  };

  const progressSteps = [
    { key: 'skills', done: draft.skills.length > 0, ur: 'ہنر', en: 'Skills' },
    { key: 'exp', done: draft.experienceYears !== undefined, ur: 'تجربہ', en: 'Exp' },
    { key: 'area', done: Boolean(draft.area && draft.city), ur: 'علاقہ', en: 'Area' },
    { key: 'wage', done: Boolean(draft.wageMin), ur: 'دیہاڑی', en: 'Wage' },
    { key: 'avail', done: draft.availability.length > 0, ur: 'دن', en: 'Days' },
  ];

  const pendingOffers = offers.filter((o) => o.status === 'invited' || o.status === 'negotiating');
  const activeDeals = deals.filter((d) => d.status === 'confirmed' || d.status === 'in_progress');
  const completedDeals = deals.filter((d) => d.status === 'completed' || d.status === 'disputed');
  const BackArrow = language === 'ur' ? ArrowRight : ArrowLeft;
  const cityAreas = PAKISTAN_AREAS.filter((a) => a.city === (draft.city || 'Karachi'));
  const draftReadyToSave = Boolean(draft.skills.length > 0 && draft.area && draft.wageMin);

  const allApplications = [...applications, ...localDemoApps.filter((d) => !applications.some((a) => a.id === d.id))];
  const allConversations = [...conversations, ...localDemoConvs.filter((d) => !conversations.some((c) => c.id === d.id))];
  const unreadMessagesCount = allConversations.reduce((sum, c) => sum + (c.unreadCounts?.[uid] || 0), 0);

  const screenTitle =
    tab === 'explore'
      ? language === 'ur'
        ? 'کام تلاش کریں'
        : 'Explore Jobs'
      : tab === 'explore_detail'
        ? language === 'ur'
          ? 'کام کی تفصیل'
          : 'Job Detail'
        : tab === 'messages'
          ? language === 'ur'
            ? 'پیغامات'
            : 'Messages'
          : tab === 'onboarding'
            ? language === 'ur'
              ? 'آواز سے پروفائل'
              : 'Voice Profile'
            : tab === 'offers'
              ? t('myOffers', language)
              : tab === 'negotiation'
                ? language === 'ur'
                  ? 'دیہاڑی پر بات چیت'
                  : 'Negotiation'
                : tab === 'jobs'
                  ? t('myJobs', language)
                  : tab === 'profile'
                    ? t('myProfile', language)
                    : '';

  const screenReadAloud =
    tab === 'explore'
      ? language === 'ur'
        ? 'یہاں کراچی اور لاہور کے تازہ کام دستیاب ہیں۔ کسی بھی کام پر دلچسپی یا پیغام دبائیں۔'
        : 'Browse live jobs in Karachi and Lahore. Tap Interested or Message on any listing.'
      : tab === 'messages'
        ? language === 'ur'
          ? `آپ کے ${allConversations.length} چیٹس اور ${unreadMessagesCount} نئے پیغامات ہیں۔`
          : `You have ${allConversations.length} conversations and ${unreadMessagesCount} unread messages.`
        : tab === 'offers'
          ? language === 'ur'
            ? `آپ کے ${pendingOffers.length} نئے کام کے آفرز ہیں۔`
            : `You have ${pendingOffers.length} open job offers.`
          : tab === 'jobs'
            ? language === 'ur'
              ? `آپ کی ${deals.length} جابز ہیں۔`
              : `You have ${deals.length} jobs.`
            : tab === 'profile'
              ? language === 'ur'
                ? `${workerProfile?.displayName || userDoc?.name} کی پروفائل۔`
                : `Profile for ${workerProfile?.displayName || userDoc?.name}.`
              : language === 'ur'
                ? onboardingPromptUr
                : onboardingPromptEn;

  return (
    <div className="max-w-3xl mx-auto px-5 pt-2 pb-28 space-y-6">
      <ToastBanner message={feedback} onDone={() => setFeedback('')} />

      {/* Sub-page transparent 56px Top Bar */}
      {tab !== 'home' && (
        <div className="h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setTab(tab === 'explore_detail' ? 'explore' : 'home')}
            aria-label={t('back', language)}
            className="min-h-[48px] min-w-[48px] rounded-full bg-white text-[#292D3A] flex items-center justify-center active:scale-[0.98] transition-transform"
          >
            <BackArrow className="w-5 h-5" strokeWidth={2} />
          </button>
          <h2 className="type-heading text-[#292D3A] truncate">{screenTitle}</h2>
          <SpeakButton text={screenReadAloud} language={language} compact />
        </div>
      )}

      {/* ================= 1. WORKER HOME ================= */}
      {tab === 'home' && (
        <div className="space-y-6 animate-card-in">
          {/* Top Greeting + Speaker Button */}
          <div className="flex items-start justify-between gap-3 pt-2">
            <div className="space-y-1 min-w-0">
              <h1 className="type-title text-[#292D3A]">
                {language === 'ur' ? `السلام علیکم، ${userDoc?.name}` : `Hi, ${userDoc?.name}`}
              </h1>
              <p className="type-caption text-[#292D3A]/65 truncate">
                {workerProfile
                  ? `${workerProfile.skills.map((s) => getSkillLabel(s, language)).join(' · ')} · ${workerProfile.area}`
                  : language === 'ur'
                    ? 'نیچے مائیک دبا کر اپنی پروفائل بنائیں'
                    : 'Tap Speak below to set up your profile'}
              </p>
            </div>
            <SpeakButton
              text={
                language === 'ur'
                  ? `السلام علیکم ${userDoc?.name}۔ آج آپ کے ${pendingOffers.length} نئے آفرز اور ${activeDeals.length} پکی جابز ہیں۔`
                  : `Welcome ${userDoc?.name}. You have ${pendingOffers.length} offers and ${activeDeals.length} confirmed jobs.`
              }
              language={language}
              compact
            />
          </div>

          {/* Availability Card with Big Mint Toggle */}
          {workerProfile && (
            <div className="bg-white rounded-[20px] p-5 flex items-center justify-between gap-4">
              <div className="space-y-0.5 min-w-0">
                <div className="type-body font-medium text-[#292D3A]">
                  {language === 'ur' ? 'آج کام کے لیے تیار ہوں' : 'Available for work today'}
                </div>
                <div className="type-caption text-[#292D3A]/65">
                  {workerProfile.isAvailable
                    ? language === 'ur'
                      ? 'ٹھیکیدار آپ کو آفر بھیج سکتے ہیں'
                      : 'Contractors can send you offers'
                    : language === 'ur'
                      ? 'آج کے لیے بند ہے'
                      : 'Paused for today'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={workerProfile.isAvailable}
                onClick={() => {
                  triggerHaptic(18);
                  void toggleWorkerAvailability(uid, !workerProfile.isAvailable);
                }}
                className={`min-h-[56px] px-5 rounded-full type-body font-medium shrink-0 active:scale-[0.98] transition-all flex items-center gap-2 ${
                  workerProfile.isAvailable
                    ? 'bg-[#5DF9C0] text-[#292D3A]'
                    : 'bg-[#292D3A]/10 text-[#292D3A]/65'
                }`}
              >
                <span
                  className={`w-3 h-3 rounded-full ${
                    workerProfile.isAvailable ? 'bg-[#292D3A]' : 'bg-[#292D3A]/35'
                  }`}
                />
                <span>{workerProfile.isAvailable ? t('available', language) : t('busy', language)}</span>
              </button>
            </div>
          )}

          {/* Quick Live Marketplace Explore Banner on Home */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(16);
              setTab('explore');
            }}
            className="w-full rounded-[24px] bg-[#3B1EFF] text-white p-5 text-start flex items-center justify-between gap-4 active:scale-[0.98] transition-transform"
          >
            <div className="space-y-1 min-w-0">
              <div className="type-heading text-white flex items-center gap-2">
                <Compass className="w-5 h-5 text-[#5DF9C0]" strokeWidth={2} />
                <span>{language === 'ur' ? 'تازہ کام دیکھیں (Explore)' : 'Explore Live Jobs'}</span>
              </div>
              <p className="type-caption text-white/80">
                {language === 'ur'
                  ? 'کراچی اور لاہور کے فوری اور روزانہ کام دیکھیں، محفوظ کریں اور ٹھیکیدار کو پیغام بھیجیں۔'
                  : 'Browse live Karachi & Lahore listings, save favorites & message contractors directly.'}
              </p>
            </div>
            <span className="min-h-[44px] px-4 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium flex items-center shrink-0">
              {language === 'ur' ? 'کھولیں' : 'Open'}
            </span>
          </button>

          {/* Unread Notification Strip (clean, only when present) */}
          {notifications.slice(0, 1).map((n) => (
            <div
              key={n.id}
              className="bg-white rounded-[20px] p-4 flex items-center justify-between gap-3 border border-[#3B1EFF]/15"
            >
              <div className="min-w-0">
                <div className="type-caption font-medium text-[#3B1EFF]">
                  {language === 'ur' ? n.titleUr : n.titleEn}
                </div>
                <div className="type-caption text-[#292D3A] truncate">
                  {language === 'ur' ? n.messageUr : n.messageEn}
                </div>
              </div>
              <SpeakButton text={language === 'ur' ? n.messageUr : n.messageEn} language={language} compact />
            </div>
          ))}

          {/* HERO 96px MIC STAGE ("Boliye") */}
          <div className="bg-white rounded-[28px] py-8 px-5 flex flex-col items-center justify-center gap-4 text-center">
            <Soundbars mode="idle" tone="ocean" size="sm" />
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setTab('onboarding');
              }}
              aria-label={t('speak', language)}
              className="w-24 h-24 rounded-full bg-[#3B1EFF] text-white flex items-center justify-center active:scale-[0.96] transition-transform"
            >
              <Mic className="w-10 h-10" strokeWidth={2} />
            </button>
            <div className="space-y-0.5">
              <div className="type-heading text-[#292D3A]">{t('speak', language)}</div>
              <p className="type-caption text-[#292D3A]/65">
                {workerProfile
                  ? language === 'ur'
                    ? 'آواز سے پروفائل اپڈیٹ کریں'
                    : 'Update your profile by voice'
                  : language === 'ur'
                    ? 'بول کر اپنی پروفائل بنائیں'
                    : 'Build your profile by voice'}
              </p>
            </div>
          </div>

          {/* 3 Clean Navigation Tiles: Mere Offers, Meri Jobs, Meri Profile */}
          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => setTab('offers')}
              className="min-h-[124px] p-4 rounded-[20px] bg-white text-start flex flex-col justify-between active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between w-full">
                <div className="w-11 h-11 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center">
                  <Inbox className="w-5 h-5" strokeWidth={2} />
                </div>
                {pendingOffers.length > 0 && (
                  <span className="min-w-[28px] h-7 px-2 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium tabular-nums inline-flex items-center justify-center">
                    {pendingOffers.length}
                  </span>
                )}
              </div>
              <span className="type-caption font-medium text-[#292D3A]">{t('myOffers', language)}</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('jobs')}
              className="min-h-[124px] p-4 rounded-[20px] bg-white text-start flex flex-col justify-between active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between w-full">
                <div className="w-11 h-11 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center">
                  <ClipboardList className="w-5 h-5" strokeWidth={2} />
                </div>
                <span className="type-heading text-[#292D3A] tabular-nums">{deals.length}</span>
              </div>
              <span className="type-caption font-medium text-[#292D3A]">{t('myJobs', language)}</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('profile')}
              className="min-h-[124px] p-4 rounded-[20px] bg-white text-start flex flex-col justify-between active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between w-full">
                <div className="w-11 h-11 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center">
                  <User className="w-5 h-5" strokeWidth={2} />
                </div>
                <span className="type-caption font-medium text-[#292D3A] tabular-nums">
                  {workerProfile?.ratingCount ? `${workerProfile.avgRating.toFixed(1)}★` : '—'}
                </span>
              </div>
              <span className="type-caption font-medium text-[#292D3A]">{t('myProfile', language)}</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= 2. VOICE ONBOARDING + TAP FALLBACK ================= */}
      {tab === 'onboarding' && (
        <div className="space-y-5 animate-card-in">
          {/* Progress Dots */}
          <div className="flex items-center justify-center gap-3 py-1">
            {progressSteps.map((step) => (
              <div key={step.key} className="flex flex-col items-center gap-1.5">
                <div
                  className={`h-2.5 rounded-full transition-all ${
                    step.done ? 'w-8 bg-[#5DF9C0]' : 'w-2.5 bg-[#292D3A]/20'
                  }`}
                />
                <span className="type-caption text-[#292D3A]/65">
                  {language === 'ur' ? step.ur : step.en}
                </span>
              </div>
            ))}
          </div>

          {/* Mode Toggle: Voice vs Tap Form */}
          <div className="bg-white rounded-full p-1 grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setShowTapForm(false)}
              className={`min-h-[48px] rounded-full type-caption font-medium transition-all ${
                !showTapForm ? 'bg-[#3B1EFF] text-white' : 'text-[#292D3A]/65'
              }`}
            >
              {language === 'ur' ? 'آواز سے بنائیں' : 'Voice Setup'}
            </button>
            <button
              type="button"
              onClick={() => setShowTapForm(true)}
              className={`min-h-[48px] rounded-full type-caption font-medium transition-all ${
                showTapForm ? 'bg-[#3B1EFF] text-white' : 'text-[#292D3A]/65'
              }`}
            >
              {language === 'ur' ? 'بٹن فارم' : 'Tap Form'}
            </button>
          </div>

          {!showTapForm ? (
            <>
              <VoiceConsole
                mode="onboarding"
                language={language}
                promptUr={onboardingPromptUr}
                promptEn={onboardingPromptEn}
                transcripts={onboardingTranscripts}
                busy={agentBusy || savingProfile}
                onOpenFallback={() => setShowTapForm(true)}
                quickReplies={[
                  {
                    labelUr: 'راج مستری، 6 سال، گلشن، 3200 روپے',
                    labelEn: 'Mason, 6 yrs, Gulshan, PKR 3,200',
                    text: 'Main rajmistri hoon, 6 saal ka tajurba hai, Gulshan-e-Iqbal Karachi mein rehta hoon, rozana 3200 se 3800 rupay leta hoon, rozana kaam ke liye available hoon.',
                  },
                  {
                    labelUr: 'نہیں، 4 سال نہیں، 6 سال',
                    labelEn: 'No, 6 years not 4',
                    text: 'Nahi, 4 saal nahi, 6 saal tajurba hai',
                  },
                  {
                    labelUr: 'ہاں، ٹھیک ہے',
                    labelEn: 'Yes, save profile',
                    text: 'Haan, theek hai, save kar dein',
                  },
                ]}
                onUtterance={handleOnboardingUtterance}
              />

              {/* Live Summary Chip List + Clean Read-Back Confirmation Card */}
              <div className="bg-white rounded-[20px] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="type-heading text-[#292D3A]">
                    {language === 'ur' ? 'آپ کی پروفائل' : 'Your Profile Summary'}
                  </h3>
                  {draftReadyToSave && <StatusChip status="confirmed" language={language} />}
                </div>

                {/* Live Chips filling in as answers are understood */}
                <div className="flex flex-wrap gap-2">
                  {draft.skills.map((s) => (
                    <span
                      key={s}
                      className="px-3.5 py-1.5 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium"
                    >
                      {getSkillLabel(s, language)}
                    </span>
                  ))}
                  {draft.experienceYears !== undefined && (
                    <span className="px-3.5 py-1.5 rounded-full bg-[#D7E8FA] text-[#292D3A] type-caption font-medium tabular-nums">
                      {draft.experienceYears} {language === 'ur' ? 'سال تجربہ' : 'yrs exp'}
                    </span>
                  )}
                  {draft.area && (
                    <span className="px-3.5 py-1.5 rounded-full bg-[#D7E8FA] text-[#292D3A] type-caption font-medium">
                      {draft.area}, {draft.city}
                    </span>
                  )}
                  {draft.wageMin && (
                    <span className="px-3.5 py-1.5 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium tabular-nums">
                      {formatWage(draft.wageMin, language)} – {formatWage(draft.wageMax || draft.wageMin + 500, language)}
                    </span>
                  )}
                  {draft.skills.length === 0 && !draft.area && !draft.wageMin && (
                    <span className="type-caption text-[#292D3A]/65">
                      {language === 'ur'
                        ? 'جیسے آپ بولیں گے، تفصیل یہاں خود بخود بھرے گی۔'
                        : 'Your details will fill in here as you speak.'}
                    </span>
                  )}
                </div>

                {draftReadyToSave && (
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <button
                      type="button"
                      disabled={savingProfile}
                      onClick={() => void persistDraftToFirestore(draft)}
                      className="min-h-[64px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
                    >
                      {savingProfile ? (
                        <Soundbars mode="loading" tone="charcoal" size="sm" />
                      ) : (
                        <Check className="w-5 h-5" strokeWidth={2} />
                      )}
                      <span>{language === 'ur' ? 'ٹھیک ہے' : 'Theek hai'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTapForm(true)}
                      className="min-h-[64px] rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-body font-medium active:scale-[0.98] transition-transform"
                    >
                      {language === 'ur' ? 'بدلیں' : 'Edit'}
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Tap-Based Fallback Form */
            <div className="bg-white rounded-[20px] p-5 space-y-6">
              <div className="space-y-3">
                <label className="block type-heading text-[#292D3A]">
                  {language === 'ur' ? '1. ہنر چنیں' : '1. Select Skills'}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {SKILL_TAXONOMY.map((sk) => {
                    const selected = draft.skills.includes(sk.id);
                    return (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            skills: selected ? prev.skills.filter((s) => s !== sk.id) : [...prev.skills, sk.id],
                          }))
                        }
                        className={`min-h-[64px] p-3 rounded-[16px] type-caption font-medium flex flex-col items-center justify-center gap-1.5 active:scale-[0.98] transition-all ${
                          selected
                            ? 'bg-[#3B1EFF] text-white'
                            : 'bg-[#D7E8FA]/45 text-[#292D3A]'
                        }`}
                      >
                        <Wrench className="w-4 h-4" strokeWidth={2} />
                        <span className="text-center leading-tight">
                          {language === 'ur' ? sk.labelUr : sk.labelEn}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Experience stepper */}
              <div className="space-y-2">
                <label className="block type-heading text-[#292D3A]">
                  {language === 'ur' ? '2. تجربہ (سال)' : '2. Experience (Years)'}
                </label>
                <div className="flex items-center justify-between gap-3 bg-[#D7E8FA]/45 rounded-[16px] p-3">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({ ...p, experienceYears: Math.max(0, (p.experienceYears ?? 2) - 1) }))
                    }
                    className="min-h-[56px] min-w-[56px] rounded-[16px] bg-white border border-[#292D3A]/10 flex items-center justify-center active:scale-[0.98]"
                    aria-label="Decrease experience"
                  >
                    <Minus className="w-5 h-5" strokeWidth={2} />
                  </button>
                  <span className="type-title text-[#292D3A] tabular-nums">{draft.experienceYears ?? 2}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({ ...p, experienceYears: Math.min(45, (p.experienceYears ?? 2) + 1) }))
                    }
                    className="min-h-[56px] min-w-[56px] rounded-[16px] bg-white border border-[#292D3A]/10 flex items-center justify-center active:scale-[0.98]"
                    aria-label="Increase experience"
                  >
                    <Plus className="w-5 h-5" strokeWidth={2} />
                  </button>
                </div>
              </div>

              {/* City & Area */}
              <div className="space-y-3">
                <label className="block type-heading text-[#292D3A]">
                  {language === 'ur' ? '3. شہر اور علاقہ' : '3. City & Area'}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {CITIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          city: c,
                          area: PAKISTAN_AREAS.find((a) => a.city === c)?.area || '',
                        }))
                      }
                      className={`min-h-[56px] rounded-[16px] type-body font-medium transition-all ${
                        draft.city === c
                          ? 'bg-[#3B1EFF] text-white'
                          : 'bg-[#D7E8FA]/45 text-[#292D3A]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                <select
                  value={draft.area || ''}
                  onChange={(e) => setDraft((p) => ({ ...p, area: e.target.value }))}
                  className="w-full min-h-[56px] px-4 rounded-[16px] bg-[#D7E8FA]/45 text-[#292D3A] type-body focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
                >
                  <option value="">{language === 'ur' ? 'علاقہ منتخب کریں' : 'Select Area'}</option>
                  {cityAreas.map((a) => (
                    <option key={a.area} value={a.area}>
                      {language === 'ur' ? `${a.areaUr} (${a.area})` : a.area}
                    </option>
                  ))}
                </select>
              </div>

              {/* Daily Wage Range steppers */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="type-caption font-medium text-[#292D3A]">
                    {language === 'ur' ? 'کم از کم دیہاڑی (خفیہ)' : 'Minimum Wage (Private)'}
                  </label>
                  <div className="flex items-center justify-between gap-2 bg-[#D7E8FA]/45 rounded-[16px] p-2.5">
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, wageMin: Math.max(800, (p.wageMin || 2500) - 100) }))}
                      className="min-h-[56px] min-w-[56px] rounded-[14px] bg-white border border-[#292D3A]/10 flex items-center justify-center"
                      aria-label="Decrease minimum wage"
                    >
                      <Minus className="w-4 h-4" strokeWidth={2} />
                    </button>
                    <span className="type-heading text-[#292D3A] tabular-nums">
                      {formatWage(draft.wageMin || 2500, language)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, wageMin: Math.min(20000, (p.wageMin || 2500) + 100) }))}
                      className="min-h-[56px] min-w-[56px] rounded-[14px] bg-white border border-[#292D3A]/10 flex items-center justify-center"
                      aria-label="Increase minimum wage"
                    >
                      <Plus className="w-4 h-4" strokeWidth={2} />
                    </button>
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="type-caption font-medium text-[#292D3A]">
                    {language === 'ur' ? 'متوقع زیادہ دیہاڑی' : 'Target Wage'}
                  </label>
                  <div className="flex items-center justify-between gap-2 bg-[#D7E8FA]/45 rounded-[16px] p-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          wageMax: Math.max(p.wageMin || 2500, (p.wageMax || 3200) - 100),
                        }))
                      }
                      className="min-h-[56px] min-w-[56px] rounded-[14px] bg-white border border-[#292D3A]/10 flex items-center justify-center"
                      aria-label="Decrease target wage"
                    >
                      <Minus className="w-4 h-4" strokeWidth={2} />
                    </button>
                    <span className="type-heading text-[#292D3A] tabular-nums">
                      {formatWage(Math.max(draft.wageMin || 2500, draft.wageMax || 3200), language)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({ ...p, wageMax: Math.min(25000, (p.wageMax || 3200) + 100) }))
                      }
                      className="min-h-[56px] min-w-[56px] rounded-[14px] bg-white border border-[#292D3A]/10 flex items-center justify-center"
                      aria-label="Increase target wage"
                    >
                      <Plus className="w-4 h-4" strokeWidth={2} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Available Days */}
              <div className="space-y-3">
                <label className="block type-heading text-[#292D3A]">
                  {language === 'ur' ? '4. دستیاب دن' : '4. Available Days'}
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, availability: ['daily'] }))}
                    className={`min-h-[48px] px-4 rounded-full type-caption font-medium transition-all ${
                      draft.availability.includes('daily')
                        ? 'bg-[#3B1EFF] text-white'
                        : 'bg-[#D7E8FA]/45 text-[#292D3A]'
                    }`}
                  >
                    {language === 'ur' ? 'روزانہ' : 'Daily'}
                  </button>
                  {WEEKDAYS.map((day) => {
                    const active = draft.availability.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() =>
                          setDraft((p) => {
                            const cleaned = p.availability.filter((d) => d !== 'daily');
                            return {
                              ...p,
                              availability: active ? cleaned.filter((d) => d !== day) : [...cleaned, day],
                            };
                          })
                        }
                        className={`min-h-[48px] px-4 rounded-full type-caption font-medium transition-all ${
                          active ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/45 text-[#292D3A]'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                disabled={savingProfile}
                onClick={() =>
                  void persistDraftToFirestore({
                    ...draft,
                    wageMin: draft.wageMin || 2500,
                    wageMax: Math.max(draft.wageMin || 2500, draft.wageMax || 3200),
                    experienceYears: draft.experienceYears ?? 2,
                    area: draft.area || cityAreas[0]?.area || 'Gulshan-e-Iqbal',
                  })
                }
                className="w-full min-h-[64px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium active:scale-[0.98] transition-transform"
              >
                {language === 'ur' ? 'پروفائل محفوظ کریں' : 'Save Worker Profile'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================= 3. OFFERS ================= */}
      {tab === 'offers' && (
        <div className="space-y-4 animate-card-in">
          {offers.length === 0 ? (
            <EmptyState
              title={language === 'ur' ? 'ابھی کوئی آفر نہیں آیا' : 'No job offers yet'}
              message={
                language === 'ur'
                  ? 'جب کوئی ٹھیکیدار آپ کے ہنر کا کام پوسٹ کرے گا تو یہاں آفر نظر آئے گا۔'
                  : 'When a contractor invites you to a matching job, it will appear right here.'
              }
              actionLabel={language === 'ur' ? 'پروفائل اپڈیٹ کریں' : 'Update Profile'}
              onAction={() => setTab('onboarding')}
            />
          ) : (
            offers.map((offer) => {
              const isUnread = offer.status === 'invited';
              return (
                <div
                  key={offer.id}
                  className={`bg-white rounded-[20px] p-5 space-y-4 overflow-hidden relative animate-card-in ${
                    isUnread ? 'ring-2 ring-[#3B1EFF]' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center shrink-0">
                        <Wrench className="w-5 h-5" strokeWidth={2} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="type-heading text-[#292D3A] truncate">
                          {getSkillLabel(offer.skill, language)}
                        </h3>
                        <div className="type-caption text-[#292D3A]/65 truncate">
                          {offer.contractorName}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusChip status={offer.status} language={language} />
                      <SpeakButton
                        text={
                          language === 'ur'
                            ? `${offer.contractorName} نے ${offer.area} میں ${offer.date} کو کام کے لیے ${offer.offeredWage} روپے روزانہ کی پیشکش کی ہے۔`
                            : `${offer.contractorName} offered PKR ${offer.offeredWage} per day in ${offer.area} on ${offer.date}.`
                        }
                        language={language}
                        compact
                      />
                    </div>
                  </div>

                  {/* Wage is the biggest element on the card */}
                  <div className="py-2">
                    <div className="type-display text-[#292D3A] tabular-nums">
                      {formatWage(offer.offeredWage, language)}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 type-caption text-[#292D3A]/65 mt-1">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-4 h-4 shrink-0" strokeWidth={2} />
                        {offer.area}, {offer.city} · {offer.distanceKm} km
                      </span>
                      <span className="tabular-nums">
                        {offer.date} · {offer.startTime} ·{' '}
                        {language === 'ur' ? `${offer.durationDays} دن` : `${offer.durationDays}d`}
                      </span>
                    </div>
                  </div>

                  {(offer.status === 'invited' || offer.status === 'negotiating') && (
                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#292D3A]/10">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(18);
                          setActiveOffer(offer);
                          setTab('negotiation');
                        }}
                        className="min-h-[64px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                      >
                        <CheckCircle2 className="w-5 h-5" strokeWidth={2} />
                        <span>{t('accept', language)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(14);
                          void updateOfferStatus(offer.id, 'declined');
                        }}
                        className="min-h-[64px] rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                      >
                        <X className="w-5 h-5" strokeWidth={2} />
                        <span>{t('reject', language)}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ================= 4. NEGOTIATION ================= */}
      {tab === 'negotiation' && activeOffer && (
        <NegotiationView
          offer={activeOffer}
          role="worker"
          currentUid={uid}
          language={language}
          workerPrivateMinWage={workerProfile?.wageMin}
          onDealLocked={() => setTab('jobs')}
          onNoDeal={() => setTab('offers')}
          onBack={() => setTab('jobs')}
        />
      )}

      {/* ================= 5. MY JOBS & TIMELINE CARDS ================= */}
      {tab === 'jobs' && (
        <div className="space-y-4 animate-card-in">
          {deals.length === 0 ? (
            <EmptyState
              icon={<Briefcase className="w-6 h-6" strokeWidth={2} />}
              title={language === 'ur' ? 'ابھی کوئی پکی جاب نہیں' : 'No confirmed jobs yet'}
              message={
                language === 'ur'
                  ? 'آفر قبول کر کے دیہاڑی طے کریں تو آپ کا کام یہاں محفوظ ہو جائے گا۔'
                  : 'Once a deal is locked in negotiation, it appears here.'
              }
              actionLabel={t('myOffers', language)}
              onAction={() => setTab('offers')}
            />
          ) : (
            [...activeDeals, ...completedDeals].map((deal) => (
              <div key={deal.id} className="bg-white rounded-[20px] p-5 space-y-4 animate-card-in">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <StatusChip status={deal.status} language={language} />
                    <h3 className="type-heading text-[#292D3A] pt-1">
                      {getSkillLabel(deal.skill, language)}
                    </h3>
                  </div>
                  <div className="text-end shrink-0">
                    <div className="type-title text-[#292D3A] tabular-nums">
                      {formatWage(deal.finalWage, language)}
                    </div>
                    <div className="type-caption text-[#292D3A]/65 tabular-nums">
                      {deal.date} · {deal.startTime}
                    </div>
                  </div>
                </div>

                {/* Clear Summary Block */}
                <div className="p-4 rounded-[16px] bg-[#D7E8FA]/45 space-y-1.5 type-caption text-[#292D3A]">
                  <div>
                    <span className="text-[#292D3A]/65">{language === 'ur' ? 'ٹھیکیدار: ' : 'Contractor: '}</span>
                    <span className="font-medium">{deal.contractorName}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#3B1EFF] shrink-0" strokeWidth={2} />
                    <span>
                      {deal.area}, {deal.city}
                    </span>
                  </div>
                  {(deal.terms?.mealIncluded || deal.terms?.transportIncluded) && (
                    <div className="text-[#292D3A]/65">
                      {deal.terms?.mealIncluded ? (language === 'ur' ? 'کھانا شامل' : 'Meal included') : ''}{' '}
                      {deal.terms?.transportIncluded ? (language === 'ur' ? '· کرایہ شامل' : '· Transport included') : ''}
                    </div>
                  )}
                </div>

                {/* Large Bottom Action Buttons: Status, Call, Directions, Rate, Masla hai */}
                <div className="space-y-2.5 pt-1">
                  {deal.status === 'confirmed' && (
                    <button
                      type="button"
                      onClick={() => void updateDealStatus(deal.id, 'in_progress')}
                      className="w-full min-h-[56px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98] transition-transform"
                    >
                      {language === 'ur' ? 'کام شروع کر دیا' : 'Mark In Progress'}
                    </button>
                  )}
                  {deal.status === 'in_progress' && (
                    <button
                      type="button"
                      onClick={() => void updateDealStatus(deal.id, 'completed')}
                      className="w-full min-h-[56px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium active:scale-[0.98] transition-transform"
                    >
                      {language === 'ur' ? 'کام مکمل ہو گیا' : 'Mark Completed'}
                    </button>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <a
                      href={`tel:${encodeURIComponent(userDoc?.phone || '')}`}
                      className="min-h-[52px] px-3 rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <Phone className="w-4 h-4 text-[#3B1EFF]" strokeWidth={2} />
                      <span>{language === 'ur' ? 'کال' : 'Call'}</span>
                    </a>
                    <a
                      href={`https://maps.google.com/?q=${encodeURIComponent(`${deal.area}, ${deal.city}, Pakistan`)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[52px] px-3 rounded-[16px] bg-white border border-[#292D3A]/10 text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <Navigation className="w-4 h-4 text-[#3B1EFF]" strokeWidth={2} />
                      <span>{language === 'ur' ? 'راستہ' : 'Directions'}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setModalState({ mode: 'rating', deal })}
                      className="min-h-[52px] px-3 rounded-[16px] bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <Star className="w-4 h-4" strokeWidth={2} />
                      <span>{language === 'ur' ? 'ریٹنگ' : 'Rate'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setModalState({ mode: 'dispute', deal })}
                      className="min-h-[52px] px-3 rounded-[16px] bg-white border border-[#E5484D]/35 text-[#E5484D] type-caption font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <AlertTriangle className="w-4 h-4" strokeWidth={2} />
                      <span>{t('problemBtn', language)}</span>
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ================= 6. WORKER PROFILE ================= */}
      {tab === 'profile' && (
        <div className="bg-white rounded-[20px] p-6 space-y-6 animate-card-in">
          <div className="flex items-center gap-4">
            <AvatarInitials name={workerProfile?.displayName || userDoc?.name || 'M'} size="lg" />
            <div className="min-w-0">
              <h2 className="type-title text-[#292D3A] truncate">
                {workerProfile?.displayName || userDoc?.name}
              </h2>
              <p className="type-caption text-[#292D3A]/65">
                {workerProfile ? `${workerProfile.area}, ${workerProfile.city}` : userDoc?.phone}
              </p>
            </div>
          </div>

          {/* 3 Big Stat Numbers */}
          <div className="grid grid-cols-3 gap-3 text-center py-4 border-y border-[#292D3A]/10">
            <div>
              <div className="type-title text-[#292D3A] tabular-nums">
                {workerProfile?.ratingCount ? workerProfile.avgRating.toFixed(1) : '—'}
              </div>
              <div className="type-caption text-[#292D3A]/65">{language === 'ur' ? 'ریٹنگ' : 'Rating'}</div>
            </div>
            <div>
              <div className="type-title text-[#292D3A] tabular-nums">
                {workerProfile?.jobsCompleted || 0}
              </div>
              <div className="type-caption text-[#292D3A]/65">{language === 'ur' ? 'مکمل کام' : 'Jobs done'}</div>
            </div>
            <div>
              <div className="type-title text-[#3B1EFF] tabular-nums">
                {workerProfile?.jobsCompleted ? `${workerProfile.completionRate}%` : '—'}
              </div>
              <div className="type-caption text-[#292D3A]/65">{language === 'ur' ? 'تکمیل' : 'Completion'}</div>
            </div>
          </div>

          {workerProfile && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="type-caption text-[#292D3A]/65">{language === 'ur' ? 'ہنر' : 'Skills'}</div>
                <div className="flex flex-wrap gap-2">
                  {workerProfile.skills.map((s) => (
                    <span
                      key={s}
                      className="px-4 py-1.5 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium"
                    >
                      {getSkillLabel(s, language)}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 type-caption pt-2">
                <div>
                  <div className="text-[#292D3A]/65">{language === 'ur' ? 'تجربہ' : 'Experience'}</div>
                  <div className="type-body font-medium text-[#292D3A] tabular-nums">
                    {workerProfile.experienceYears} {language === 'ur' ? 'سال' : 'years'}
                  </div>
                </div>
                <div>
                  <div className="text-[#292D3A]/65">{language === 'ur' ? 'دستیاب دن' : 'Available'}</div>
                  <div className="type-body font-medium text-[#292D3A]">
                    {workerProfile.availability.join(', ')}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-[16px] bg-[#D7E8FA]/50 space-y-0.5">
                <div className="type-caption text-[#292D3A]/65">
                  {language === 'ur' ? 'آپ کی خفیہ دیہاڑی کی حد (صرف آپ کو نظر آتی ہے)' : 'Your private daily wage range (only visible to you)'}
                </div>
                <div className="type-heading text-[#292D3A] tabular-nums">
                  {formatWage(workerProfile.wageMin, language)} – {formatWage(workerProfile.wageMax, language)}
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setTab('onboarding')}
            className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform"
          >
            <Mic className="w-5 h-5" strokeWidth={2} />
            <span>{language === 'ur' ? 'آواز سے تبدیل کریں' : 'Edit by voice'}</span>
          </button>
        </div>
      )}

      {/* ================= 7. EXPLORE LIVE MARKETPLACE ================= */}
      {tab === 'explore' && (
        <ExploreFeed
          workerUid={uid}
          workerProfile={workerProfile}
          applications={allApplications}
          language={language}
          onSelectJob={(job) => {
            setSelectedExploreJob(job);
            setTab('explore_detail');
          }}
          onFeedback={setFeedback}
        />
      )}

      {/* ================= 7B. JOB LISTING DETAIL ================= */}
      {tab === 'explore_detail' && selectedExploreJob && (
        <JobDetailView
          job={selectedExploreJob}
          workerProfile={workerProfile}
          currentUid={uid}
          currentName={workerProfile?.displayName || userDoc!.name}
          language={language}
          isSaved={savedJobIds.has(selectedExploreJob.id)}
          existingApplication={allApplications.find((a) => a.jobId === selectedExploreJob.id) || null}
          onToggleSave={() => {
            const currently = savedJobIds.has(selectedExploreJob.id);
            void toggleSavedJobBookmark(uid, selectedExploreJob.id, currently).catch(() => {});
          }}
          onApplied={(app, conv) => {
            if (selectedExploreJob.isDemo) {
              setLocalDemoApps((prev) => [app, ...prev.filter((a) => a.id !== app.id)]);
              setLocalDemoConvs((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
            }
          }}
          onWithdrawn={(appId) => {
            setLocalDemoApps((prev) => prev.filter((a) => a.id !== appId));
          }}
          onOpenChat={(conv) => {
            if (conv.isDemo) {
              setLocalDemoConvs((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
            }
            setActiveConvId(conv.id);
            setTab('messages');
          }}
          onFeedback={setFeedback}
        />
      )}

      {/* ================= 8. REAL-TIME MESSAGES ================= */}
      {tab === 'messages' && (
        <MessagingCenter
          currentUid={uid}
          currentName={workerProfile?.displayName || userDoc!.name}
          currentPhone={userDoc?.phone || ''}
          role="worker"
          language={language}
          conversations={allConversations}
          initialConversationId={activeConvId}
          onClearInitialConversation={() => setActiveConvId(null)}
          onFeedback={setFeedback}
        />
      )}

      {/* Fixed 5-Item Worker Bottom Navigation: Home, Explore, Messages, Jobs, Profile */}
      <nav
        aria-label="Worker navigation"
        className="fixed bottom-0 inset-x-0 z-30 bg-white border-t border-[#292D3A]/10 shadow-sheet pb-safe"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-5 h-[72px] px-1.5 items-center">
          {(
            [
              { id: 'home', icon: Home, label: language === 'ur' ? 'ہوم' : 'Home', badge: 0 },
              { id: 'explore', icon: Compass, label: language === 'ur' ? 'تلاش' : 'Explore', badge: 0 },
              {
                id: 'messages',
                icon: MessageCircle,
                label: language === 'ur' ? 'پیغامات' : 'Messages',
                badge: unreadMessagesCount,
              },
              {
                id: 'jobs',
                icon: ClipboardList,
                label: language === 'ur' ? 'کام' : 'Jobs',
                badge: pendingOffers.length,
              },
              { id: 'profile', icon: User, label: language === 'ur' ? 'پروفائل' : 'Profile', badge: 0 },
            ] as const
          ).map((item) => {
            const active =
              tab === item.id ||
              (item.id === 'home' && tab === 'onboarding') ||
              (item.id === 'explore' && tab === 'explore_detail') ||
              (item.id === 'jobs' && (tab === 'offers' || tab === 'negotiation'));
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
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
          currentRole="worker"
          language={language}
          onClose={() => setModalState(null)}
          onComplete={() => {}}
        />
      )}
    </div>
  );
};
