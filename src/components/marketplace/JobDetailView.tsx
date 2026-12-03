import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Flag,
  Home,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Utensils,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  AppLanguage,
  ApplicationDoc,
  ConversationDoc,
  JobDoc,
  WorkerProfileDoc,
} from '../../../shared/types.ts';
import { getLocalizedCityName, getSkillLabel } from '../../../shared/taxonomy.ts';
import { t } from '../../../shared/i18n.ts';
import {
  formatDurationLabel,
  formatRelativeTime,
  formatWageRange,
  scoreListingForWorker,
} from '../../../shared/marketplace.ts';
import { apiFetch } from '../../lib/api.ts';
import {
  applyToMarketplaceJob,
  fileSafetyReportDoc,
  getOrCreateMarketplaceConversation,
  incrementJobViewCount,
  loadJobImages,
  loadJobPrivateLocation,
  withdrawJobApplication,
} from '../../lib/firestoreData.ts';
import { SpeakButton } from '../SpeakButton.tsx';
import {
  AvatarInitials,
  BottomSheet,
  Soundbars,
  StatusChip,
  triggerHaptic,
} from '../ui/DesignSystem.tsx';
import { VoiceTextarea } from '../ui/VoiceField.tsx';
import { SkillBadgeList } from '../ui/SkillPicker.tsx';

interface JobDetailViewProps {
  job: JobDoc;
  workerProfile: WorkerProfileDoc | null;
  currentUid: string;
  currentName: string;
  language: AppLanguage;
  isSaved: boolean;
  existingApplication: ApplicationDoc | null;
  onToggleSave: () => void;
  onApplied: (app: ApplicationDoc, conv: ConversationDoc) => void;
  onWithdrawn?: (appId: string) => void;
  onOpenChat: (conv: ConversationDoc) => void;
  onFeedback?: (msg: string) => void;
}

const QUICK_INTEREST_NOTES = [
  { ur: 'میں دستیاب ہوں، کل صبح آ سکتا ہوں۔', en: 'I am available and can start tomorrow morning.' },
  { ur: 'میرا اسی کام میں تجربہ ہے، بات کریں۔', en: 'I have experience in this work, let us talk.' },
  { ur: 'میرے پاس اپنے اوزار موجود ہیں۔', en: 'I have my own tools ready.' },
];

const REPORT_REASONS = [
  { ur: 'ایڈوانس پیسے یا فیس مانگی جا رہی ہے', en: 'Asking for advance fee / scam' },
  { ur: 'جعلی یا غلط اشتہار', en: 'Fake or misleading listing' },
  { ur: 'نامناسب زبان یا رویہ', en: 'Abusive or inappropriate content' },
];

export const JobDetailView: React.FC<JobDetailViewProps> = ({
  job,
  workerProfile,
  currentUid,
  currentName,
  language,
  isSaved,
  existingApplication,
  onToggleSave,
  onApplied,
  onWithdrawn,
  onOpenChat,
  onFeedback,
}) => {
  const [gallery, setGallery] = useState<string[]>(() => {
    if (job.demoImages?.length) return job.demoImages;
    return job.coverThumb ? [job.coverThumb] : [];
  });
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);

  const [applyOpen, setApplyOpen] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0].en);
  const [reportDetails, setReportDetails] = useState('');
  const [reporting, setReporting] = useState(false);
  const [revealedAddress, setRevealedAddress] = useState<string>(job.address || '');

  const fit = useMemo(() => scoreListingForWorker(job, workerProfile), [job, workerProfile]);
  const skills = job.skills?.length ? job.skills : [job.skill];
  const localizedCity = getLocalizedCityName(job.city, language, job.province);
  const locationSummary = job.localityHint ? `${job.localityHint}, ${localizedCity}` : localizedCity;
  const title = job.title?.trim() || `${getSkillLabel(job.skill, language)} — ${locationSummary}`;
  const isApplied = Boolean(existingApplication && existingApplication.status !== 'withdrawn');
  const canSeePrivateAddress = Boolean(
    job.showFullAddressPublic ||
      job.contractorId === currentUid ||
      job.invitedWorkerIds?.includes(currentUid) ||
      existingApplication?.status === 'offered' ||
      existingApplication?.status === 'hired'
  );

  // Record view count, lazy-load full-res images & private site address if authorized
  useEffect(() => {
    void incrementJobViewCount(job);
    if (!job.isDemo && (job.imageCount || 0) > 0) {
      void loadJobImages(job.id).then((imgs) => {
        if (imgs.length > 0) setGallery(imgs.map((i) => i.dataUrl));
      });
    }
    if (!job.isDemo && !job.address && canSeePrivateAddress) {
      void loadJobPrivateLocation(job.id).then((priv) => {
        if (priv?.address) setRevealedAddress(priv.address);
      });
    } else if (job.address) {
      setRevealedAddress(job.address);
    }
  }, [job, canSeePrivateAddress]);

  const effectiveAddress = canSeePrivateAddress ? revealedAddress || job.address || '' : '';

  const ttsSummary =
    language === 'ur'
      ? `${title}۔ اجرت ${formatWageRange(job, 'ur')}۔ شہر ${locationSummary}۔ تاریخ ${job.startDate || job.date}۔ ${job.description || job.notes || ''}`
      : `${title}. Pay ${formatWageRange(job, 'en')}. City ${locationSummary}. Start ${job.startDate || job.date}. ${job.description || job.notes || ''}`;

  const handleConfirmInterest = async () => {
    setSubmitting(true);
    try {
      try {
        await apiFetch('/api/marketplace/check-rate-limit', {
          method: 'POST',
          body: JSON.stringify({ action: 'apply_job' }),
        });
      } catch (rlErr) {
        const msg = rlErr instanceof Error ? rlErr.message : '';
        if (/limit|too many|429|حد/i.test(msg)) {
          throw rlErr;
        }
      }

      const workerSnapshot: WorkerProfileDoc = workerProfile || {
        uid: currentUid,
        displayName: currentName,
        skills: [job.skill],
        customSkills: [],
        experienceYears: 1,
        city: job.city,
        cityId: job.cityId,
        province: job.province,
        customCity: job.customCity,
        localityHint: '',
        showLocalityHint: false,
        wageMin: job.wageMin || job.offeredWage,
        wageMax: job.wageMax || job.offeredWage,
        availability: ['daily'],
        avgRating: 0,
        ratingCount: 0,
        jobsCompleted: 0,
        completionRate: 100,
        noShows: 0,
        isAvailable: true,
        flagged: false,
      };

      if (job.isDemo) {
        const convId = `demo_conv_${job.id}_${currentUid}`;
        const demoConv: ConversationDoc = {
          id: convId,
          jobId: job.id,
          jobTitle: title,
          jobWageSummary: formatWageRange(job, 'en'),
          jobStatus: job.status,
          participants: [currentUid, job.contractorId],
          workerId: currentUid,
          workerName: currentName,
          contractorId: job.contractorId,
          contractorName: job.contractorName,
          lastMessage: note.trim() || 'Interested in this job',
          lastMessageAt: new Date().toISOString(),
          unreadCounts: { [currentUid]: 0, [job.contractorId]: 1 },
          status: 'active',
          messageCount: 1,
          isDemo: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const demoApp: ApplicationDoc = {
          id: `${job.id}_${currentUid}`,
          jobId: job.id,
          jobTitle: title,
          workerId: currentUid,
          workerName: currentName,
          workerSkills: workerSnapshot.skills,
          workerCustomSkills: workerSnapshot.customSkills,
          workerCity: workerSnapshot.city,
          workerProvince: workerSnapshot.province,
          workerLocalityHint: workerSnapshot.showLocalityHint ? workerSnapshot.localityHint : '',
          workerRating: workerSnapshot.avgRating,
          workerJobsCompleted: workerSnapshot.jobsCompleted,
          contractorId: job.contractorId,
          contractorName: job.contractorName,
          message: note.trim(),
          status: 'interested',
          matchScore: fit.score,
          matchReasonUr: fit.reasonUr,
          matchReasonEn: fit.reasonEn,
          distanceKm: fit.distanceKm,
          conversationId: convId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        triggerHaptic([20, 25]);
        setApplyOpen(false);
        onApplied(demoApp, demoConv);
        onFeedback?.(language === 'ur' ? 'آپ کی دلچسپی بھیج دی گئی!' : 'Interest sent!');
        return;
      }

      const res = await applyToMarketplaceJob({
        job,
        worker: workerSnapshot,
        message: note.trim(),
        matchScore: fit.score,
        matchReasonUr: fit.reasonUr,
        matchReasonEn: fit.reasonEn,
        distanceKm: fit.distanceKm,
      });
      triggerHaptic([20, 25]);
      setApplyOpen(false);
      onApplied(res.application, res.conversation);
      onFeedback?.(language === 'ur' ? 'آپ کی دلچسپی ٹھیکیدار کو بھیج دی گئی!' : 'Interest sent to contractor!');
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not apply');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    if (!existingApplication) return;
    setSubmitting(true);
    try {
      if (!job.isDemo) {
        await withdrawJobApplication(existingApplication, job);
      }
      onWithdrawn?.(existingApplication.id);
      onFeedback?.(language === 'ur' ? 'درخواست واپس لے لی گئی۔' : 'Application withdrawn.');
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not withdraw');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartMessage = async () => {
    setChatBusy(true);
    try {
      if (job.isDemo) {
        const demoConv: ConversationDoc = {
          id: `demo_conv_${job.id}_${currentUid}`,
          jobId: job.id,
          jobTitle: title,
          jobWageSummary: formatWageRange(job, 'en'),
          jobStatus: job.status,
          participants: [currentUid, job.contractorId],
          workerId: currentUid,
          workerName: currentName,
          contractorId: job.contractorId,
          contractorName: job.contractorName,
          lastMessage: language === 'ur' ? 'بات چیت شروع کریں' : 'Start chatting',
          lastMessageAt: new Date().toISOString(),
          unreadCounts: { [currentUid]: 0, [job.contractorId]: 0 },
          status: 'active',
          messageCount: 0,
          isDemo: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        onOpenChat(demoConv);
        return;
      }
      const conv = await getOrCreateMarketplaceConversation({
        job,
        workerId: currentUid,
        workerName: currentName,
      });
      onOpenChat(conv);
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not open chat');
    } finally {
      setChatBusy(false);
    }
  };

  const handleShare = async () => {
    const shareText = `${title} — ${formatWageRange(job, language)} (${locationSummary})`;
    try {
      if (navigator.share) {
        await navigator.share({ title, text: shareText });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        onFeedback?.(language === 'ur' ? 'تفصیل کاپی ہو گئی۔' : 'Listing copied to clipboard.');
      }
    } catch {
      // user cancelled share
    }
  };

  const handleReportSubmit = async () => {
    setReporting(true);
    try {
      if (!job.isDemo) {
        await fileSafetyReportDoc({
          reporterId: currentUid,
          targetType: 'job',
          targetId: job.id,
          reason: reportReason,
          details: reportDetails,
        }).catch(() => {});
      }
      await apiFetch('/api/marketplace/report', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'job',
          targetId: job.id,
          reason: reportReason,
          details: reportDetails,
        }),
      });
      setReportOpen(false);
      setReportDetails('');
      onFeedback?.(language === 'ur' ? 'رپورٹ درج ہو گئی۔ شکریہ!' : 'Report submitted for review.');
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Could not submit report');
    } finally {
      setReporting(false);
    }
  };

  return (
    <div className="space-y-4 pb-28 animate-card-in">
      {/* Photo Carousel (if any) */}
      {gallery.length > 0 && (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {gallery.map((src, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setZoomSrc(src)}
              className="shrink-0 w-[84%] sm:w-[320px] h-[200px] rounded-[20px] overflow-hidden border border-[#292D3A]/10 bg-white"
            >
              <img src={src} alt={`${title} ${i + 1}`} className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* Hero Summary Card */}
      <div className="bg-white rounded-[20px] p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {job.urgency === 'urgent' && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#3B1EFF] text-white type-caption font-medium">
                <Zap className="w-3.5 h-3.5" strokeWidth={2.2} />
                <span>{language === 'ur' ? 'فوری' : 'Urgent'}</span>
              </span>
            )}
            <StatusChip status={job.status} language={language} />
            <span className="type-caption text-[#292D3A]/55 tabular-nums">
              {formatRelativeTime(job.createdAt, language)}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <SpeakButton text={ttsSummary} language={language} compact />
            <button
              type="button"
              onClick={() => void handleShare()}
              aria-label="Share"
              className="min-h-[40px] min-w-[40px] rounded-full bg-[#D7E8FA]/55 text-[#292D3A] flex items-center justify-center"
            >
              <Share2 className="w-4 h-4" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              aria-label="Report"
              className="min-h-[40px] min-w-[40px] rounded-full bg-[#E5484D]/10 text-[#E5484D] flex items-center justify-center"
            >
              <Flag className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <div className="type-display text-[#292D3A] tabular-nums leading-tight">
            {formatWageRange(job, language)}
          </div>
          <h2 className="type-title text-[#292D3A]">{title}</h2>
        </div>

        {/* Skills */}
        <SkillBadgeList
          skills={skills}
          customSkills={job.customSkills}
          otherSkill={job.otherSkill}
          language={language}
        />

        {/* Core Logistics Grid */}
        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#292D3A]/10 type-caption">
          <div className="p-3 rounded-[14px] bg-[#D7E8FA]/35 space-y-1">
            <div className="text-[#292D3A]/60 inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[#3B1EFF]" />
              <span>{t('cityLabel', language)}</span>
            </div>
            <div className="font-medium text-[#292D3A]">
              {locationSummary}
            </div>
            {effectiveAddress ? (
              <div className="space-y-1 pt-0.5">
                <p className="text-[#292D3A]/80 leading-snug">{effectiveAddress}</p>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${effectiveAddress}, ${job.city}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#3B1EFF] font-medium underline"
                >
                  <Navigation className="w-3 h-3" />
                  <span>{t('directionsBtn', language)}</span>
                </a>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1 text-[#292D3A]/55 text-[11px] leading-tight">
                <Lock className="w-3 h-3 shrink-0" />
                <span>{t('addressLockedNote', language)}</span>
              </div>
            )}
          </div>

          <div className="p-3 rounded-[14px] bg-[#D7E8FA]/35 space-y-0.5 tabular-nums">
            <div className="text-[#292D3A]/60 inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-[#3B1EFF]" />
              <span>{language === 'ur' ? 'آغاز' : 'Start'}</span>
            </div>
            <div className="font-medium text-[#292D3A]">{job.startDate || job.date}</div>
            <div className="text-[#292D3A]/65">{job.startTime || '08:00'}</div>
          </div>

          <div className="p-3 rounded-[14px] bg-[#D7E8FA]/35 space-y-0.5 tabular-nums">
            <div className="text-[#292D3A]/60 inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#3B1EFF]" />
              <span>{language === 'ur' ? 'مدت' : 'Duration'}</span>
            </div>
            <div className="font-medium text-[#292D3A]">{formatDurationLabel(job, language)}</div>
          </div>

          <div className="p-3 rounded-[14px] bg-[#D7E8FA]/35 space-y-0.5 tabular-nums">
            <div className="text-[#292D3A]/60 inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-[#3B1EFF]" />
              <span>{language === 'ur' ? 'تعداد' : 'Slots'}</span>
            </div>
            <div className="font-medium text-[#292D3A]">
              {job.filledCount || 0}/{job.headcount} {language === 'ur' ? 'مکمل' : 'filled'}
            </div>
          </div>
        </div>

        {/* Included Extras */}
        {job.extras && (job.extras.meals || job.extras.transport || job.extras.tools || job.extras.accommodation) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {job.extras.meals && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium">
                <Utensils className="w-4 h-4" />
                <span>{language === 'ur' ? 'کھانا شامل' : 'Meals provided'}</span>
              </span>
            )}
            {job.extras.transport && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium">
                <Car className="w-4 h-4" />
                <span>{language === 'ur' ? 'سواری شامل' : 'Transport provided'}</span>
              </span>
            )}
            {job.extras.tools && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#D7E8FA] text-[#292D3A] type-caption font-medium">
                <Wrench className="w-4 h-4" />
                <span>{language === 'ur' ? 'اوزار مہیا' : 'Tools provided'}</span>
              </span>
            )}
            {job.extras.accommodation && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#D7E8FA] text-[#292D3A] type-caption font-medium">
                <Home className="w-4 h-4" />
                <span>{language === 'ur' ? 'رہائش مہیا' : 'Accommodation'}</span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Why This Fits You Card */}
      <div className="bg-[#292D3A] text-white rounded-[20px] p-5 flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="type-caption text-[#5DF9C0] font-medium inline-flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" strokeWidth={2} />
            <span>{language === 'ur' ? 'یہ کام آپ کے لیے کیوں موزوں ہے' : 'Why this fits you'}</span>
          </div>
          <p className="type-body text-white">
            {language === 'ur' ? fit.reasonUr : fit.reasonEn}
          </p>
        </div>
        <span className="px-3.5 py-1.5 rounded-full bg-[#5DF9C0] text-[#292D3A] type-heading font-medium tabular-nums shrink-0">
          {fit.score}%
        </span>
      </div>

      {/* Description */}
      {(job.description || job.notes) && (
        <div className="bg-white rounded-[20px] p-5 space-y-2">
          <h3 className="type-heading text-[#292D3A]">
            {language === 'ur' ? 'کام کی تفصیل' : 'Work Details'}
          </h3>
          <p className="type-body text-[#292D3A]/85 whitespace-pre-line">
            {job.description || job.notes}
          </p>
        </div>
      )}

      {/* Contractor Mini-Profile */}
      <div className="bg-white rounded-[20px] p-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <AvatarInitials name={job.contractorName} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="type-heading text-[#292D3A] truncate">{job.contractorName}</span>
              {job.contractorVerified && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] type-caption font-medium shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" strokeWidth={2} />
                  <span>{language === 'ur' ? 'تصدیق شدہ' : 'Verified'}</span>
                </span>
              )}
            </div>
            <div className="type-caption text-[#292D3A]/65 tabular-nums flex items-center gap-3 mt-0.5">
              {typeof job.contractorRating === 'number' && job.contractorRating > 0 && (
                <span className="inline-flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-[#292D3A] text-[#292D3A]" />
                  <span>{job.contractorRating.toFixed(1)}</span>
                </span>
              )}
              <span>
                {job.contractorJobsCompleted || 0}{' '}
                {language === 'ur' ? 'مکمل کام' : 'completed jobs'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Bottom Action Bar */}
      <div className="fixed bottom-16 inset-x-0 z-20 px-5 pb-3 pointer-events-none">
        <div className="max-w-4xl mx-auto bg-white rounded-[20px] p-3 shadow-sheet border border-[#292D3A]/10 flex items-center gap-2.5 pointer-events-auto">
          <button
            type="button"
            onClick={onToggleSave}
            aria-label="Save job"
            className={`min-h-[56px] min-w-[56px] rounded-[16px] flex items-center justify-center border ${
              isSaved
                ? 'bg-[#3B1EFF]/10 border-[#3B1EFF] text-[#3B1EFF]'
                : 'bg-white border-[#292D3A]/15 text-[#292D3A]'
            }`}
          >
            <Bookmark className="w-5 h-5" strokeWidth={2} fill={isSaved ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            disabled={chatBusy}
            onClick={() => void handleStartMessage()}
            className="min-h-[56px] px-4 rounded-[16px] bg-[#D7E8FA] text-[#292D3A] type-body font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            <MessageCircle className="w-5 h-5 text-[#3B1EFF]" strokeWidth={2} />
            <span>{language === 'ur' ? 'پیغام' : 'Message'}</span>
          </button>

          {isApplied ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleWithdraw()}
              className="flex-1 min-h-[56px] px-4 rounded-[16px] bg-[#292D3A] text-white type-body font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]"
            >
              <CheckCircle2 className="w-5 h-5 text-[#5DF9C0]" strokeWidth={2} />
              <span>{language === 'ur' ? 'درخواست دی گئی (واپس)' : 'Applied (Withdraw)'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => setApplyOpen(true)}
              className="flex-1 min-h-[56px] px-4 rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]"
            >
              <CheckCircle2 className="w-5 h-5" strokeWidth={2.2} />
              <span>{language === 'ur' ? 'دلچسپی ہے' : 'Interested'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Express Interest Bottom Sheet */}
      <BottomSheet
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        title={language === 'ur' ? 'دلچسپی کا پیغام بھیجیں' : 'Express Interest'}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setApplyOpen(false)}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'منسوخ' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirmInterest()}
              className="min-h-[54px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-50"
            >
              {submitting ? (
                <Soundbars mode="loading" tone="charcoal" size="sm" />
              ) : (
                <CheckCircle2 className="w-5 h-5 shrink-0" />
              )}
              <span>{language === 'ur' ? 'دلچسپی بھیجیں' : 'Confirm'}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="type-caption text-[#292D3A]/70">
            {language === 'ur'
              ? 'ٹھیکیدار کو مختصر پیغام منتخب کریں یا خود لکھیں (اختیاری):'
              : 'Pick a quick reply or add a short note for the contractor (optional):'}
          </p>
          <div className="flex flex-wrap gap-2">
            {QUICK_INTEREST_NOTES.map((q, idx) => {
              const txt = language === 'ur' ? q.ur : q.en;
              const active = note === txt;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setNote(txt)}
                  className={`px-3.5 py-2.5 rounded-[14px] type-caption font-medium text-start transition-colors ${
                    active
                      ? 'bg-[#3B1EFF] text-white'
                      : 'bg-[#D7E8FA]/65 text-[#292D3A]'
                  }`}
                >
                  {txt}
                </button>
              );
            })}
          </div>
          <VoiceTextarea
            rows={3}
            maxLength={500}
            value={note}
            onChange={setNote}
            language={language}
            label={language === 'ur' ? 'آپ کا پیغام' : 'Your note'}
            promptText={language === 'ur' ? 'ٹھیکیدار کے لیے مختصر پیغام بولیں یا لکھیں' : 'Speak or type a short note for the contractor'}
            placeholder={language === 'ur' ? 'اپنا پیغام لکھیں یا بولیں...' : 'Write or speak a short message...'}
          />
        </div>
      </BottomSheet>

      {/* Report Bottom Sheet */}
      <BottomSheet
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title={language === 'ur' ? 'اشتہار کی رپورٹ کریں' : 'Report Listing'}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setReportOpen(false)}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {language === 'ur' ? 'منسوخ' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={reporting}
              onClick={() => void handleReportSubmit()}
              className="min-h-[54px] rounded-[16px] bg-[#E5484D] text-white type-body font-medium active:scale-[0.98] disabled:opacity-50"
            >
              {reporting ? '...' : language === 'ur' ? 'رپورٹ بھیجیں' : 'Submit Report'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="space-y-2">
            {REPORT_REASONS.map((r, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setReportReason(r.en)}
                className={`w-full min-h-[50px] px-4 py-2.5 rounded-[14px] text-start type-caption font-medium border transition-colors ${
                  reportReason === r.en
                    ? 'border-[#E5484D] bg-[#E5484D]/10 text-[#E5484D]'
                    : 'border-[#292D3A]/15 bg-white text-[#292D3A]'
                }`}
              >
                {language === 'ur' ? r.ur : r.en}
              </button>
            ))}
          </div>
          <VoiceTextarea
            rows={3}
            maxLength={400}
            value={reportDetails}
            onChange={setReportDetails}
            language={language}
            label={language === 'ur' ? 'مزید تفصیل (اختیاری)' : 'Additional details (optional)'}
            placeholder={language === 'ur' ? 'مزید تفصیل بولیں یا لکھیں...' : 'Speak or type additional details...'}
          />
        </div>
      </BottomSheet>

      {/* Photo Zoom Lightbox (portaled to document.body so parent transforms never clip it) */}
      {zoomSrc &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="fixed inset-0 z-[105] bg-[#292D3A]/92 flex items-center justify-center p-5"
            onClick={() => setZoomSrc(null)}
          >
            <button
              type="button"
              onClick={() => setZoomSrc(null)}
              aria-label="Close photo"
              className="absolute top-5 end-5 min-w-[44px] min-h-[44px] rounded-full bg-white text-[#292D3A] flex items-center justify-center shadow-sheet active:scale-95"
            >
              <X className="w-5 h-5" strokeWidth={2} />
            </button>
            <img
              src={zoomSrc}
              alt={title}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[85dvh] rounded-[16px] object-contain"
            />
          </div>,
          document.body
        )}
    </div>
  );
};
