import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bookmark,
  Compass,
  Search,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase.ts';
import { apiFetch } from '../../lib/api.ts';
import { toggleSavedJobBookmark } from '../../lib/firestoreData.ts';
import {
  CITIES,
  getSkillLabel,
  SKILL_TAXONOMY,
  type SkillId,
} from '../../../shared/taxonomy.ts';
import type {
  AppLanguage,
  ApplicationDoc,
  JobDoc,
  SavedJobDoc,
  WorkerProfileDoc,
} from '../../../shared/types.ts';
import {
  isListingExpired,
  scoreListingForWorker,
  toMillis,
} from '../../../shared/marketplace.ts';
import { BottomSheet, EmptyState, triggerHaptic } from '../ui/DesignSystem.tsx';
import { VoiceInput } from '../ui/VoiceField.tsx';
import { ListingCard } from './ListingCard.tsx';

interface ExploreFeedProps {
  workerUid: string;
  workerProfile: WorkerProfileDoc | null;
  applications: ApplicationDoc[];
  language: AppLanguage;
  onSelectJob: (job: JobDoc) => void;
  onFeedback?: (msg: string) => void;
}

type FeedTab = 'for_you' | 'newest' | 'urgent' | 'saved';
type SortMode = 'best_match' | 'newest' | 'highest_pay' | 'nearest';

const EXPLORE_CACHE_KEY = 'emazdoor_explore_cache_v1';

export const ExploreFeed: React.FC<ExploreFeedProps> = ({
  workerUid,
  workerProfile,
  applications,
  language,
  onSelectJob,
  onFeedback,
}) => {
  const [liveJobs, setLiveJobs] = useState<JobDoc[]>([]);
  const [seededJobs, setSeededJobs] = useState<JobDoc[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const [feedTab, setFeedTab] = useState<FeedTab>('for_you');
  const [searchQuery, setSearchQuery] = useState('');
  const [liveError, setLiveError] = useState('');

  const [filterOpen, setFilterOpen] = useState(false);
  const [filterCity, setFilterCity] = useState<'all' | 'Karachi' | 'Lahore'>('all');
  const [filterSkill, setFilterSkill] = useState<'all' | SkillId>('all');
  const [filterMinWage, setFilterMinWage] = useState<number>(0);
  const [filterUrgentOnly, setFilterUrgentOnly] = useState(false);
  const [filterMealsOnly, setFilterMealsOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortMode>('best_match');

  const [visibleCount, setVisibleCount] = useState(15);
  const [newArrivalsCount, setNewArrivalsCount] = useState(0);
  const knownLiveIdsRef = useRef<Set<string>>(new Set());
  const firstSnapshotRef = useRef(true);

  // Load offline cached feed immediately for instant paint
  useEffect(() => {
    try {
      const raw = localStorage.getItem(EXPLORE_CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as JobDoc[];
        if (Array.isArray(cached) && cached.length > 0) {
          setSeededJobs(cached);
          setLoading(false);
        }
      }
    } catch {
      // ignore cache errors
    }
  }, []);

  // Fetch seeded demo marketplace listings
  useEffect(() => {
    void apiFetch<{ listings: JobDoc[] }>('/api/marketplace/seeded')
      .then((res) => {
        const list = res.listings || [];
        setSeededJobs(list);
        try {
          localStorage.setItem(EXPLORE_CACHE_KEY, JSON.stringify(list.slice(0, 20)));
        } catch {
          // ignore
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // Real-time Firestore listener on all active contractor listings
  useEffect(() => {
    const q = query(
      collection(db, 'jobs'),
      where('status', 'in', ['open', 'matching', 'partially_filled'])
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setLiveError('');
        const docs = snap.docs
          .map((d) => {
            const raw = d.data() as Omit<JobDoc, 'id'>;
            return {
              id: d.id,
              ...raw,
              createdAt: raw.createdAt || new Date().toISOString(),
            } as JobDoc;
          })
          .filter((j) => !isListingExpired(j) && j.riskFlag !== 'high');

        if (firstSnapshotRef.current) {
          docs.forEach((j) => knownLiveIdsRef.current.add(j.id));
          firstSnapshotRef.current = false;
        } else {
          let newlyAdded = 0;
          for (const j of docs) {
            if (!knownLiveIdsRef.current.has(j.id)) {
              knownLiveIdsRef.current.add(j.id);
              newlyAdded += 1;
            }
          }
          if (newlyAdded > 0 && window.scrollY > 180) {
            setNewArrivalsCount((c) => c + newlyAdded);
          }
        }
        setLiveJobs(docs);
        setLoading(false);
      },
      (err) => {
        console.warn('Explore live jobs listener error:', err);
        setLiveError(
          language === 'ur'
            ? 'لائیو اشتہارات لوڈ ہونے میں عارضی مسئلہ آیا، دوبارہ کوشش جاری ہے۔'
            : 'Temporary issue loading live contractor listings.'
        );
        setLoading(false);
      }
    );
    return () => unsub();
  }, [language]);

  // Real-time savedJobs bookmarks
  useEffect(() => {
    if (!workerUid) return;
    const q = query(collection(db, 'savedJobs'), where('workerId', '==', workerUid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const next = new Set<string>();
        snap.docs.forEach((d) => {
          const data = d.data() as SavedJobDoc;
          if (data.jobId) next.add(data.jobId);
        });
        setSavedIds(next);
      },
      () => {}
    );
    return () => unsub();
  }, [workerUid]);

  const appliedJobIds = useMemo(
    () => new Set(applications.filter((a) => a.status !== 'withdrawn').map((a) => a.jobId)),
    [applications]
  );

  const mergedJobs = useMemo(() => {
    const map = new Map<string, JobDoc>();
    for (const j of liveJobs) map.set(j.id, j);
    for (const j of seededJobs) {
      if (!map.has(j.id)) map.set(j.id, j);
    }
    return Array.from(map.values()).filter(
      (j) => ['open', 'matching', 'partially_filled'].includes(j.status) && !isListingExpired(j)
    );
  }, [liveJobs, seededJobs]);

  const scoredAndFiltered = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return mergedJobs
      .map((job) => ({
        job,
        fit: scoreListingForWorker(job, workerProfile),
      }))
      .filter(({ job }) => {
        if (feedTab === 'urgent' && job.urgency !== 'urgent') return false;
        if (feedTab === 'saved' && !savedIds.has(job.id)) return false;
        if (filterCity !== 'all' && job.city !== filterCity) return false;
        if (filterSkill !== 'all') {
          const skills = job.skills?.length ? job.skills : [job.skill];
          if (!skills.includes(filterSkill)) return false;
        }
        if (filterMinWage > 0 && (job.wageMax || job.offeredWage || 0) < filterMinWage) return false;
        if (filterUrgentOnly && job.urgency !== 'urgent') return false;
        if (filterMealsOnly && !job.extras?.meals) return false;
        if (qLower) {
          const hay = `${job.title || ''} ${job.description || ''} ${job.area} ${job.city} ${job.contractorName} ${job.skill}`.toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Urgent always ranks first on For You & Urgent tabs
        if (feedTab === 'for_you' || feedTab === 'urgent') {
          const ua = a.job.urgency === 'urgent' ? 1 : 0;
          const ub = b.job.urgency === 'urgent' ? 1 : 0;
          if (ua !== ub) return ub - ua;
        }
        if (feedTab === 'newest' || sortBy === 'newest') {
          return toMillis(b.job.createdAt) - toMillis(a.job.createdAt);
        }
        if (sortBy === 'highest_pay') {
          return (b.job.wageMax || b.job.offeredWage) - (a.job.wageMax || a.job.offeredWage);
        }
        if (sortBy === 'nearest') {
          return a.fit.distanceKm - b.fit.distanceKm;
        }
        // On For You, prioritize real live contractor listings ahead of demo placeholders when scores are close
        const liveDiff = (b.job.isDemo ? 0 : 1) - (a.job.isDemo ? 0 : 1);
        if (liveDiff !== 0 && Math.abs(b.fit.score - a.fit.score) <= 15) return liveDiff;
        if (b.fit.score !== a.fit.score) return b.fit.score - a.fit.score;
        return toMillis(b.job.createdAt) - toMillis(a.job.createdAt);
      });
  }, [
    mergedJobs,
    workerProfile,
    feedTab,
    savedIds,
    filterCity,
    filterSkill,
    filterMinWage,
    filterUrgentOnly,
    filterMealsOnly,
    searchQuery,
    sortBy,
  ]);

  const activeFilterCount =
    (filterCity !== 'all' ? 1 : 0) +
    (filterSkill !== 'all' ? 1 : 0) +
    (filterMinWage > 0 ? 1 : 0) +
    (filterUrgentOnly ? 1 : 0) +
    (filterMealsOnly ? 1 : 0);

  const clearAllFilters = () => {
    setFilterCity('all');
    setFilterSkill('all');
    setFilterMinWage(0);
    setFilterUrgentOnly(false);
    setFilterMealsOnly(false);
    setSearchQuery('');
  };

  const handleToggleSave = async (jobId: string) => {
    const currently = savedIds.has(jobId);
    triggerHaptic(14);
    try {
      await toggleSavedJobBookmark(workerUid, jobId, currently);
      onFeedback?.(
        currently
          ? language === 'ur'
            ? 'محفوظ فہرست سے ہٹا دیا گیا'
            : 'Removed from saved'
          : language === 'ur'
            ? 'کام محفوظ کر لیا گیا'
            : 'Job saved'
      );
    } catch {
      onFeedback?.(language === 'ur' ? 'محفوظ کرنے میں مسئلہ آیا' : 'Could not update saved jobs');
    }
  };

  return (
    <div className="space-y-4 animate-card-in">
      {/* Floating "N naye jobs" pill when new live listings arrive while scrolled down */}
      {newArrivalsCount > 0 && (
        <div className="fixed top-16 inset-x-0 z-30 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={() => {
              setNewArrivalsCount(0);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="pointer-events-auto min-h-[44px] px-4 rounded-full bg-[#3B1EFF] text-white type-caption font-medium shadow-sheet inline-flex items-center gap-1.5"
          >
            <ArrowUp className="w-4 h-4" strokeWidth={2.2} />
            <span>
              {language === 'ur' ? `${newArrivalsCount} نئے کام آئے` : `${newArrivalsCount} new jobs`}
            </span>
          </button>
        </div>
      )}

      {liveError && (
        <div role="alert" className="p-3 rounded-[14px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium">
          {liveError}
        </div>
      )}

      {/* Search Bar with Inline Mic Toggle, Read-Aloud & Filter Button */}
      <div className="flex items-start gap-2">
        <VoiceInput
          variant="white"
          value={searchQuery}
          onChange={setSearchQuery}
          language={language}
          leadingIcon={<Search className="w-4 h-4" strokeWidth={2} />}
          promptText={language === 'ur' ? 'علاقہ یا کام کا نام بول کر تلاش کریں' : 'Speak an area or job skill to search'}
          placeholder={language === 'ur' ? 'علاقہ یا کام تلاش کریں...' : 'Search area, skill, or title...'}
          className="flex-1 min-w-0"
        />

        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          aria-label="Open filters"
          className={`relative min-h-[56px] min-w-[54px] px-3.5 rounded-[16px] border flex items-center justify-center gap-1.5 type-caption font-medium shrink-0 ${
            activeFilterCount > 0
              ? 'bg-[#3B1EFF] border-[#3B1EFF] text-white'
              : 'bg-white border-[#292D3A]/15 text-[#292D3A]'
          }`}
        >
          <SlidersHorizontal className="w-5 h-5" strokeWidth={2} />
          {activeFilterCount > 0 && <span className="tabular-nums">{activeFilterCount}</span>}
        </button>
      </div>

      {/* 4 Explore Tabs: Mere liye, Naye, Urgent, Mehfooz */}
      <div className="grid grid-cols-4 gap-1.5 bg-white p-1.5 rounded-[16px] border border-[#292D3A]/10">
        {([
          { id: 'for_you', ur: 'میرے لیے', en: 'For You' },
          { id: 'newest', ur: 'نئے', en: 'Newest' },
          { id: 'urgent', ur: 'فوری', en: 'Urgent', icon: Zap },
          { id: 'saved', ur: 'محفوظ', en: 'Saved', icon: Bookmark },
        ] as const).map((tb) => {
          const active = feedTab === tb.id;
          return (
            <button
              key={tb.id}
              type="button"
              onClick={() => setFeedTab(tb.id)}
              className={`min-h-[44px] px-2 rounded-[12px] type-caption font-medium transition-colors flex items-center justify-center gap-1 ${
                active ? 'bg-[#3B1EFF] text-white' : 'text-[#292D3A]/70'
              }`}
            >
              <span>{language === 'ur' ? tb.ur : tb.en}</span>
            </button>
          );
        })}
      </div>

      {/* Removable Active Filter Chips */}
      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {filterCity !== 'all' && (
            <button
              type="button"
              onClick={() => setFilterCity('all')}
              className="px-3 py-1.5 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1"
            >
              <span>{filterCity}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {filterSkill !== 'all' && (
            <button
              type="button"
              onClick={() => setFilterSkill('all')}
              className="px-3 py-1.5 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1"
            >
              <span>{getSkillLabel(filterSkill, language)}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {filterMinWage > 0 && (
            <button
              type="button"
              onClick={() => setFilterMinWage(0)}
              className="px-3 py-1.5 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1 tabular-nums"
            >
              <span>≥ PKR {filterMinWage.toLocaleString()}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {filterUrgentOnly && (
            <button
              type="button"
              onClick={() => setFilterUrgentOnly(false)}
              className="px-3 py-1.5 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1"
            >
              <span>{language === 'ur' ? 'صرف فوری' : 'Urgent only'}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {filterMealsOnly && (
            <button
              type="button"
              onClick={() => setFilterMealsOnly(false)}
              className="px-3 py-1.5 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium inline-flex items-center gap-1"
            >
              <span>{language === 'ur' ? 'کھانا شامل' : 'Meals included'}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={clearAllFilters}
            className="px-3 py-1.5 rounded-full bg-white text-[#292D3A]/70 type-caption font-medium"
          >
            {language === 'ur' ? 'سب صاف کریں' : 'Clear all'}
          </button>
        </div>
      )}

      {/* Feed List */}
      {loading && mergedJobs.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bg-white rounded-[20px] p-5 space-y-3 animate-pulse">
              <div className="h-7 w-40 rounded-full bg-[#D7E8FA]" />
              <div className="h-5 w-3/4 rounded-full bg-[#D7E8FA]/70" />
              <div className="h-4 w-1/2 rounded-full bg-[#D7E8FA]/50" />
            </div>
          ))}
        </div>
      ) : scoredAndFiltered.length === 0 ? (
        <EmptyState
          icon={<Compass className="w-6 h-6" strokeWidth={2} />}
          title={
            feedTab === 'saved'
              ? language === 'ur'
                ? 'کوئی محفوظ کام نہیں'
                : 'No saved jobs yet'
              : language === 'ur'
                ? 'اس فلٹر میں کوئی کام نہیں ملا'
                : 'No matching jobs found'
          }
          message={
            feedTab === 'saved'
              ? language === 'ur'
                ? 'کسی بھی کام پر بک مارک دبائیں تاکہ بعد میں آسانی سے دیکھ سکیں۔'
                : 'Tap the bookmark icon on any listing to save it here.'
              : language === 'ur'
                ? 'فلٹرز صاف کر کے تمام دستیاب کام دیکھیں۔'
                : 'Clear filters to see all available daily-wage listings.'
          }
          actionLabel={activeFilterCount > 0 || searchQuery ? (language === 'ur' ? 'فلٹرز صاف کریں' : 'Clear filters') : undefined}
          onAction={activeFilterCount > 0 || searchQuery ? clearAllFilters : undefined}
        />
      ) : (
        <div className="space-y-3.5">
          {scoredAndFiltered.slice(0, visibleCount).map(({ job, fit }) => (
            <ListingCard
              key={job.id}
              job={job}
              language={language}
              fit={fit}
              isSaved={savedIds.has(job.id)}
              hasApplied={appliedJobIds.has(job.id)}
              onToggleSave={() => void handleToggleSave(job.id)}
              onClick={() => onSelectJob(job)}
            />
          ))}

          {scoredAndFiltered.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 15)}
              className="w-full min-h-[56px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#3B1EFF] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'مزید کام دیکھیں' : 'Load more listings'}
            </button>
          )}
        </div>
      )}

      {/* Filters & Sort Bottom Sheet */}
      <BottomSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title={language === 'ur' ? 'فلٹرز اور ترتیب' : 'Filters & Sort'}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={clearAllFilters}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'صاف کریں' : 'Reset'}
            </button>
            <button
              type="button"
              onClick={() => setFilterOpen(false)}
              className="min-h-[54px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'دکھائیں' : 'Apply'}
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          <div className="space-y-2.5">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'ترتیب' : 'Sort by'}
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {([
                { id: 'best_match', ur: 'بہترین میچ', en: 'Best match' },
                { id: 'newest', ur: 'تازہ ترین', en: 'Newest' },
                { id: 'highest_pay', ur: 'زیادہ اجرت', en: 'Highest pay' },
                { id: 'nearest', ur: 'قریب ترین', en: 'Nearest' },
              ] as const).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortBy(s.id)}
                  className={`min-h-[48px] px-3 py-2 rounded-[14px] type-caption font-medium active:scale-[0.98] transition-colors ${
                    sortBy === s.id ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                  }`}
                >
                  {language === 'ur' ? s.ur : s.en}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'شہر' : 'City'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['all', ...CITIES] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFilterCity(c)}
                  className={`min-h-[46px] px-3 py-2 rounded-[14px] type-caption font-medium active:scale-[0.98] transition-colors ${
                    filterCity === c ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                  }`}
                >
                  {c === 'all' ? (language === 'ur' ? 'سب' : 'All') : c}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'مہارت' : 'Skill'}
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFilterSkill('all')}
                className={`min-h-[42px] px-3.5 py-1.5 rounded-full type-caption font-medium active:scale-[0.98] transition-colors ${
                  filterSkill === 'all' ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                }`}
              >
                {language === 'ur' ? 'تمام' : 'All'}
              </button>
              {SKILL_TAXONOMY.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setFilterSkill(s.id)}
                  className={`min-h-[42px] px-3.5 py-1.5 rounded-full type-caption font-medium active:scale-[0.98] transition-colors ${
                    filterSkill === s.id ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                  }`}
                >
                  {language === 'ur' ? s.labelUr : s.labelEn}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'کم از کم اجرت (PKR)' : 'Minimum Pay (PKR)'}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[0, 2000, 3000, 3500].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFilterMinWage(val)}
                  className={`min-h-[46px] px-3 rounded-[14px] type-caption font-medium tabular-nums active:scale-[0.98] transition-colors ${
                    filterMinWage === val ? 'bg-[#3B1EFF] text-white' : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                  }`}
                >
                  {val === 0 ? (language === 'ur' ? 'سب' : 'Any') : `${val.toLocaleString()}+`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="type-caption font-medium text-[#292D3A] block">
              {language === 'ur' ? 'ترجیحات' : 'Preferences'}
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setFilterUrgentOnly((v) => !v)}
                className={`min-h-[48px] px-3 py-2 rounded-[14px] type-caption font-medium active:scale-[0.98] transition-colors ${
                  filterUrgentOnly ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#D7E8FA]/50 text-[#292D3A]'
                }`}
              >
                {language === 'ur' ? 'صرف فوری کام' : 'Urgent only'}
              </button>
              <button
                type="button"
                onClick={() => setFilterMealsOnly((v) => !v)}
                className={`min-h-[48px] px-3 py-2 rounded-[14px] type-caption font-medium active:scale-[0.98] transition-colors ${
                  filterMealsOnly ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#D7E8FA]/50 text-[#292D3A]'
                }`}
              >
                {language === 'ur' ? 'کھانا شامل ہو' : 'Meals included'}
              </button>
            </div>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
