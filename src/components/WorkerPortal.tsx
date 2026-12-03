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
  Edit3,
  Home,
  Inbox,
  MapPin,
  MessageCircle,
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
  formatCombinedSkillLabels,
  getLocalizedCityName,
  getSkillLabel,
  normalizeCityValue,
  type ProvinceId,
  type SkillId,
} from '../../shared/taxonomy.ts';
import { t } from '../../shared/i18n.ts';
import type {
  AddressParts,
  ApplicationDoc,
  ConversationDoc,
  CustomCityInfo,
  CustomSkillEntry,
  DealDoc,
  GeoCoords,
  JobDoc,
  NotificationDoc,
  OfferDoc,
  SavedJobDoc,
  WillingToWorkIn,
} from '../../shared/types.ts';
import { SpeakButton } from './SpeakButton.tsx';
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
import { VoiceInput } from './ui/VoiceField.tsx';
import { CityPickerField, readLastUsedCity, WillingToWorkSelector } from './ui/CityPicker.tsx';
import { SkillBadgeList, SkillPicker } from './ui/SkillPicker.tsx';
import { AddressField } from './ui/AddressField.tsx';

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
  customSkills: CustomSkillEntry[];
  experienceYears?: number;
  city: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  willingToWorkIn: WillingToWorkIn;
  address: string;
  addressParts?: AddressParts;
  localityHint?: string;
  showLocalityHint: boolean;
  coords?: GeoCoords | null;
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

  // Profile setup / editor state
  const [openedProfileEditor, setOpenedProfileEditor] = useState(false);
  const [draft, setDraft] = useState<WorkerDraft>(() => {
    if (workerProfile) {
      const ci = normalizeCityValue(workerProfile.city, workerProfile.province, workerProfile.customCity);
      return {
        displayName: workerProfile.displayName || userDoc?.name || '',
        skills: workerProfile.skills || [],
        customSkills: workerProfile.customSkills || [],
        experienceYears: workerProfile.experienceYears,
        city: ci.city,
        cityId: workerProfile.cityId || ci.cityId,
        province: workerProfile.province || ci.province,
        customCity: workerProfile.customCity ?? ci.customCity,
        willingToWorkIn: workerProfile.willingToWorkIn || { scope: 'home_only', cities: [] },
        address: workerProfile.address || '',
        addressParts: workerProfile.addressParts,
        localityHint: workerProfile.localityHint || '',
        showLocalityHint: workerProfile.showLocalityHint ?? true,
        coords: workerProfile.coords || null,
        wageMin: workerProfile.wageMin,
        wageMax: workerProfile.wageMax,
        availability: workerProfile.availability || ['daily'],
      };
    }
    const lastCity = readLastUsedCity();
    return {
      displayName: userDoc?.name || '',
      skills: [],
      customSkills: [],
      experienceYears: undefined,
      city: lastCity?.city || '',
      cityId: lastCity?.cityId || '',
      province: lastCity?.province,
      customCity: lastCity?.customCity || null,
      willingToWorkIn: { scope: 'home_only', cities: [] },
      address: '',
      localityHint: '',
      showLocalityHint: true,
      coords: null,
      wageMin: undefined,
      wageMax: undefined,
      availability: ['daily'],
    };
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [feedback, setFeedback] = useState('');

  // Keep draft synced if workerProfile loads later
  useEffect(() => {
    if (workerProfile) {
      const ci = normalizeCityValue(workerProfile.city, workerProfile.province, workerProfile.customCity);
      setDraft({
        displayName: workerProfile.displayName,
        skills: workerProfile.skills || [],
        customSkills: workerProfile.customSkills || [],
        experienceYears: workerProfile.experienceYears,
        city: ci.city,
        cityId: workerProfile.cityId || ci.cityId,
        province: workerProfile.province || ci.province,
        customCity: workerProfile.customCity ?? ci.customCity,
        willingToWorkIn: workerProfile.willingToWorkIn || { scope: 'home_only', cities: [] },
        address: workerProfile.address || '',
        addressParts: workerProfile.addressParts,
        localityHint: workerProfile.localityHint || '',
        showLocalityHint: workerProfile.showLocalityHint ?? true,
        coords: workerProfile.coords || null,
        wageMin: workerProfile.wageMin,
        wageMax: workerProfile.wageMax,
        availability: workerProfile.availability,
      });
      if (tab === 'onboarding' && !openedProfileEditor) {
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
    const hasSkill = target.skills.length > 0 || target.customSkills.length > 0;
    if (!hasSkill || !target.city.trim() || !target.wageMin) {
      setFeedback(
        language === 'ur'
          ? 'کم از کم ایک ہنر، شہر اور کم از کم دیہاڑی درج کریں۔'
          : 'Please provide at least one skill, city, and minimum daily wage.'
      );
      return;
    }
    setSavingProfile(true);
    setFeedback('');
    try {
      const effectiveSkills: SkillId[] =
        target.skills.length > 0
          ? target.skills
          : [target.customSkills[0]?.mappedSkillId || 'helper'];
      const ci = normalizeCityValue(target.city, target.province, target.customCity);

      await saveWorkerProfileAndDirectory({
        uid,
        displayName: target.displayName || userDoc!.name,
        skills: effectiveSkills,
        customSkills: target.customSkills,
        experienceYears: target.experienceYears ?? 1,
        city: ci.city,
        cityId: target.cityId || ci.cityId,
        province: target.province || ci.province,
        customCity: target.customCity ?? ci.customCity,
        willingToWorkIn: target.willingToWorkIn,
        address: target.address,
        addressParts: target.addressParts,
        localityHint: target.localityHint,
        showLocalityHint: target.showLocalityHint,
        coords: target.coords,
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
        introTranscript: workerProfile?.introTranscript || '',
      });
      triggerHaptic([24, 30, 36]);
      const savedUr = 'شاباش! آپ کی پروفائل محفوظ ہو گئی ہے۔ اب آپ کو کام کے آفرز مل سکیں گے۔';
      const savedEn = 'Your worker profile is saved! You can now receive matched job offers.';
      speakText(language === 'ur' ? savedUr : savedEn, language);
      setFeedback(language === 'ur' ? savedUr : savedEn);
      setOpenedProfileEditor(false);
      setTab('home');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const progressSteps = [
    { key: 'skills', done: draft.skills.length + draft.customSkills.length > 0, ur: 'ہنر', en: 'Skills' },
    { key: 'exp', done: draft.experienceYears !== undefined, ur: 'تجربہ', en: 'Exp' },
    { key: 'city', done: Boolean(draft.city), ur: 'شہر', en: 'City' },
    { key: 'wage', done: Boolean(draft.wageMin), ur: 'دیہاڑی', en: 'Wage' },
    { key: 'avail', done: draft.availability.length > 0, ur: 'دن', en: 'Days' },
  ];

  const pendingOffers = offers.filter((o) => o.status === 'invited' || o.status === 'negotiating');
  const activeDeals = deals.filter((d) => d.status === 'confirmed' || d.status === 'in_progress');
  const completedDeals = deals.filter((d) => d.status === 'completed' || d.status === 'disputed');
  const BackArrow = language === 'ur' ? ArrowRight : ArrowLeft;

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
              ? 'پروفائل سیٹ اپ'
              : 'Worker Profile Setup'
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
        ? 'یہاں پاکستان بھر کے تازہ کام دستیاب ہیں۔ کسی بھی کام پر دلچسپی یا پیغام دبائیں۔'
        : 'Browse live jobs across Pakistan. Tap Interested or Message on any listing.'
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
                ? 'اپنی مہارتیں منتخب کریں اور ہر خانے میں مائیک دبا کر بولیں یا ٹائپ کریں۔'
                : 'Select your skills and tap the mic on any field to speak or type your details.';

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
                  ? `${formatCombinedSkillLabels(workerProfile.skills, workerProfile.customSkills, language, 3)} · ${getLocalizedCityName(workerProfile.city, language, workerProfile.province)}`
                  : language === 'ur'
                    ? 'کام شروع کرنے کے لیے اپنی پروفائل مکمل کریں'
                    : 'Complete your profile below to get job offers'}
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
                  ? 'پاکستان بھر کے فوری اور روزانہ کام دیکھیں، محفوظ کریں اور ٹھیکیدار کو پیغام بھیجیں۔'
                  : 'Browse live listings across Pakistan, save favorites & message contractors directly.'}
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

          {/* Profile Quick Action Card (replaces legacy separate voice call console) */}
          <div className="bg-white rounded-[24px] p-5 flex items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="type-heading text-[#292D3A]">
                {workerProfile
                  ? language === 'ur'
                    ? 'آپ کی مزدور پروفائل تیار ہے'
                    : 'Your Worker Profile'
                  : language === 'ur'
                    ? 'مزدور پروفائل مکمل کریں'
                    : 'Set Up Your Profile'}
              </div>
              <p className="type-caption text-[#292D3A]/65">
                {workerProfile
                  ? language === 'ur'
                    ? `${formatWage(workerProfile.wageMin, language)} – ${formatWage(workerProfile.wageMax, language)} · ${workerProfile.experienceYears} سال تجربہ`
                    : `${formatWage(workerProfile.wageMin, language)} – ${formatWage(workerProfile.wageMax, language)} · ${workerProfile.experienceYears} yrs exp`
                  : language === 'ur'
                    ? 'ہر خانے میں مائیک دبا کر بولیں یا ٹائپ کریں'
                    : 'Fill your skills, city & wage using voice or tap'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(18);
                setOpenedProfileEditor(true);
                setTab('onboarding');
              }}
              className="min-h-[48px] px-4 rounded-[14px] bg-[#D7E8FA] text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1.5 shrink-0 active:scale-[0.98]"
            >
              <Edit3 className="w-4 h-4" strokeWidth={2} />
              <span>
                {workerProfile
                  ? language === 'ur'
                    ? 'تبدیل کریں'
                    : 'Edit'
                  : language === 'ur'
                    ? 'بنائیں'
                    : 'Setup'}
              </span>
            </button>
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

      {/* ================= 2. UNIFIED PROFILE FORM (INLINE VOICE ON EVERY FIELD) ================= */}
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

          <div className="bg-white rounded-[20px] p-5 space-y-6">
            <VoiceInput
              id="worker-profile-name"
              label={language === 'ur' ? 'آپ کا نام' : 'Your Name'}
              promptText={language === 'ur' ? 'اپنا نام بولیں یا لکھیں' : 'Speak or enter your name'}
              value={draft.displayName || ''}
              onChange={(v) => setDraft((p) => ({ ...p, displayName: v }))}
              language={language}
              placeholder={language === 'ur' ? 'مثلاً محمد طارق' : 'e.g. Muhammad Tariq'}
            />

            <SkillPicker
              label={language === 'ur' ? '1. ہنر چنیں' : '1. Select Skills'}
              mode="multiple"
              selectedSkills={draft.skills}
              onChangeSkills={(next) => setDraft((prev) => ({ ...prev, skills: next }))}
              customSkills={draft.customSkills}
              onChangeCustomSkills={(next) => setDraft((prev) => ({ ...prev, customSkills: next }))}
              maxCustom={3}
              language={language}
            />

            {/* Experience with inline Voice + Stepper */}
            <div className="space-y-2.5">
              <label className="block type-heading text-[#292D3A]">
                {language === 'ur' ? '2. تجربہ (سال)' : '2. Experience (Years)'}
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({ ...p, experienceYears: Math.max(0, (p.experienceYears ?? 2) - 1) }))
                  }
                  className="min-h-[56px] min-w-[56px] rounded-[16px] bg-white border border-[#292D3A]/15 flex items-center justify-center active:scale-[0.98] shrink-0"
                  aria-label="Decrease experience"
                >
                  <Minus className="w-5 h-5" strokeWidth={2} />
                </button>
                <div className="flex-1 min-w-0">
                  <VoiceInput
                    id="worker-profile-exp"
                    voiceMode="number"
                    dir="ltr"
                    value={draft.experienceYears !== undefined ? String(draft.experienceYears) : '2'}
                    onChange={(v) => {
                      const digits = v.replace(/[^\d]/g, '');
                      setDraft((p) => ({
                        ...p,
                        experienceYears: digits ? Math.min(45, Number(digits)) : 0,
                      }));
                    }}
                    language={language}
                    promptText={language === 'ur' ? 'اپنے تجربے کے سال بولیں یا لکھیں' : 'Speak or enter years of experience'}
                    placeholder="5"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({ ...p, experienceYears: Math.min(45, (p.experienceYears ?? 2) + 1) }))
                  }
                  className="min-h-[56px] min-w-[56px] rounded-[16px] bg-white border border-[#292D3A]/15 flex items-center justify-center active:scale-[0.98] shrink-0"
                  aria-label="Increase experience"
                >
                  <Plus className="w-5 h-5" strokeWidth={2} />
                </button>
              </div>
            </div>

            {/* City, Travel Scope & Full Address (optional) */}
            <div className="space-y-4">
              <div className="type-heading text-[#292D3A]">
                {language === 'ur' ? '3. شہر اور پتہ' : '3. City & Address'}
              </div>

              <CityPickerField
                label={t('city', language)}
                required
                value={{
                  city: draft.city,
                  cityId: draft.cityId,
                  province: draft.province,
                  customCity: draft.customCity,
                }}
                onChange={(picked) =>
                  setDraft((p) => ({
                    ...p,
                    city: picked.city,
                    cityId: picked.cityId,
                    province: picked.province,
                    customCity: picked.customCity,
                  }))
                }
                language={language}
              />

              {draft.city && (
                <WillingToWorkSelector
                  homeCity={draft.city}
                  homeProvince={draft.province}
                  value={draft.willingToWorkIn}
                  onChange={(next) => setDraft((p) => ({ ...p, willingToWorkIn: next }))}
                  language={language}
                />
              )}

              <AddressField
                id="worker-profile-address"
                city={draft.city}
                value={{
                  address: draft.address,
                  addressParts: draft.addressParts,
                  localityHint: draft.localityHint,
                  coords: draft.coords,
                }}
                onChange={(addrVal) =>
                  setDraft((p) => ({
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
                aria-checked={draft.showLocalityHint}
                onClick={() => setDraft((p) => ({ ...p, showLocalityHint: !p.showLocalityHint }))}
                className="w-full min-h-[52px] px-4 py-2.5 rounded-[16px] bg-[#D7E8FA]/35 flex items-center justify-between gap-3 text-start"
              >
                <span className="type-caption font-medium text-[#292D3A]">
                  {t('showLocalityHint', language)}
                </span>
                <span
                  className={`px-3 py-1 rounded-full text-[12px] font-medium shrink-0 ${
                    draft.showLocalityHint ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#292D3A]/15 text-[#292D3A]/70'
                  }`}
                >
                  {draft.showLocalityHint ? (language === 'ur' ? 'آن' : 'On') : language === 'ur' ? 'بند' : 'Off'}
                </span>
              </button>
            </div>

            {/* Daily Wage Range with Inline Voice */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <VoiceInput
                id="worker-wage-min"
                label={language === 'ur' ? 'کم از کم دیہاڑی (خفیہ)' : 'Minimum Wage (Private)'}
                promptText={language === 'ur' ? 'اپنی کم از کم روزانہ دیہاڑی روپے میں بولیں یا لکھیں' : 'Speak or enter your minimum daily wage'}
                voiceMode="number"
                dir="ltr"
                value={draft.wageMin ? String(draft.wageMin) : '2500'}
                onChange={(v) => {
                  const digits = v.replace(/[^\d]/g, '');
                  setDraft((p) => ({ ...p, wageMin: digits ? Math.min(25000, Number(digits)) : 0 }));
                }}
                language={language}
                placeholder="2500"
              />
              <VoiceInput
                id="worker-wage-max"
                label={language === 'ur' ? 'متوقع زیادہ دیہاڑی' : 'Target Daily Wage'}
                promptText={language === 'ur' ? 'اپنی متوقع زیادہ دیہاڑی روپے میں بولیں یا لکھیں' : 'Speak or enter your target daily wage'}
                voiceMode="number"
                dir="ltr"
                value={draft.wageMax ? String(draft.wageMax) : '3200'}
                onChange={(v) => {
                  const digits = v.replace(/[^\d]/g, '');
                  setDraft((p) => ({ ...p, wageMax: digits ? Math.min(30000, Number(digits)) : 0 }));
                }}
                language={language}
                placeholder="3200"
              />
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
              onClick={() => {
                const minW = Math.max(500, draft.wageMin || 2500);
                const maxW = Math.max(minW, draft.wageMax || 3200);
                void persistDraftToFirestore({
                  ...draft,
                  wageMin: minW,
                  wageMax: maxW,
                  experienceYears: draft.experienceYears ?? 2,
                });
              }}
              className="w-full min-h-[64px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50"
            >
              {savingProfile ? (
                <Soundbars mode="loading" tone="charcoal" size="sm" />
              ) : (
                <Check className="w-5 h-5" strokeWidth={2.2} />
              )}
              <span>{language === 'ur' ? 'پروفائل محفوظ کریں' : 'Save Worker Profile'}</span>
            </button>
          </div>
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
              onAction={() => {
                setOpenedProfileEditor(true);
                setTab('onboarding');
              }}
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
                            ? `${offer.contractorName} نے ${offer.address || offer.localityHint || getLocalizedCityName(offer.city, 'ur', offer.province)} میں ${offer.date} کو کام کے لیے ${offer.offeredWage} روپے روزانہ کی پیشکش کی ہے۔`
                            : `${offer.contractorName} offered PKR ${offer.offeredWage} per day in ${offer.address || offer.localityHint || offer.city} on ${offer.date}.`
                        }
                        language={language}
                        compact
                      />
                    </div>
                  </div>

                  {offer.customSkills && offer.customSkills.length > 0 && (
                    <SkillBadgeList customSkills={offer.customSkills} language={language} compact />
                  )}

                  {/* Wage is the biggest element on the card */}
                  <div className="py-2">
                    <div className="type-display text-[#292D3A] tabular-nums">
                      {formatWage(offer.offeredWage, language)}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 type-caption text-[#292D3A]/65 mt-1">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-4 h-4 shrink-0" strokeWidth={2} />
                        {offer.address
                          ? `${offer.address}, ${getLocalizedCityName(offer.city, language, offer.province)}`
                          : offer.localityHint
                            ? `${offer.localityHint}, ${getLocalizedCityName(offer.city, language, offer.province)}`
                            : getLocalizedCityName(offer.city, language, offer.province)}{' '}
                        · {offer.distanceKm} km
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
                      {deal.address
                        ? `${deal.address}, ${getLocalizedCityName(deal.city, language, deal.province)}`
                        : deal.localityHint
                          ? `${deal.localityHint}, ${getLocalizedCityName(deal.city, language, deal.province)}`
                          : getLocalizedCityName(deal.city, language, deal.province)}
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
                      href={`https://maps.google.com/?q=${encodeURIComponent(
                        `${deal.address || deal.localityHint || ''} ${deal.city}, Pakistan`.trim()
                      )}`}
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
                {workerProfile
                  ? `${workerProfile.address ? `${workerProfile.address}, ` : ''}${getLocalizedCityName(workerProfile.city, language, workerProfile.province)}`
                  : userDoc?.phone}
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
                <SkillBadgeList
                  skills={workerProfile.skills}
                  customSkills={workerProfile.customSkills}
                  language={language}
                />
              </div>

              {workerProfile.willingToWorkIn && workerProfile.willingToWorkIn.scope !== 'home_only' && (
                <div className="p-3.5 rounded-[14px] bg-[#D7E8FA]/35 type-caption text-[#292D3A]">
                  <span className="text-[#292D3A]/65">{t('alsoWillingToWorkIn', language)}: </span>
                  <span className="font-medium">
                    {workerProfile.willingToWorkIn.scope === 'pakistan'
                      ? t('anywhereInPakistan', language)
                      : workerProfile.willingToWorkIn.scope === 'province'
                        ? t('anywhereInProvince', language)
                        : workerProfile.willingToWorkIn.cities
                            .map((c) => getLocalizedCityName(c, language))
                            .join(' · ')}
                  </span>
                </div>
              )}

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
            onClick={() => {
              setOpenedProfileEditor(true);
              setTab('onboarding');
            }}
            className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform"
          >
            <Edit3 className="w-5 h-5" strokeWidth={2} />
            <span>{language === 'ur' ? 'پروفائل تبدیل کریں' : 'Edit Profile'}</span>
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
