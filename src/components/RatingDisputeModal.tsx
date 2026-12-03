import React, { useEffect, useRef, useState } from 'react';
import { Check, Mic, Square, Star } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { saveDisputeRecord, saveImmutableRating } from '../lib/firestoreData.ts';
import { speakText, startBrowserRecognition } from '../lib/voice.ts';
import type { AppLanguage, DealDoc, DisputeStatement, SentimentLabel } from '../../shared/types.ts';
import { SpeakButton } from './SpeakButton.tsx';
import { BottomSheet, Soundbars, triggerHaptic } from './ui/DesignSystem.tsx';

interface RatingDisputeModalProps {
  mode: 'rating' | 'dispute';
  deal: DealDoc;
  currentUid: string;
  currentRole: 'worker' | 'contractor';
  language: AppLanguage;
  onClose: () => void;
  onComplete: () => void;
}

export const RatingDisputeModal: React.FC<RatingDisputeModalProps> = ({
  mode,
  deal,
  currentUid,
  currentRole,
  language,
  onClose,
  onComplete,
}) => {
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [wasNoShow, setWasNoShow] = useState(false);
  const [listening, setListening] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const recRef = useRef<{ stop: () => void } | null>(null);
  const [resultMsg, setResultMsg] = useState<{
    titleUr: string;
    titleEn: string;
    bodyUr: string;
    bodyEn: string;
    resolutionUr?: string;
    resolutionEn?: string;
    flagged?: boolean;
  } | null>(null);

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore stop errors on unmount
      }
    };
  }, []);

  const targetUid = currentRole === 'contractor' ? deal.workerId : deal.contractorId;
  const targetName =
    (currentRole === 'contractor' ? deal.workerName : deal.contractorName) ||
    (language === 'ur' ? 'صارف' : 'User');
  const targetRole = currentRole === 'contractor' ? 'worker' : 'contractor';

  const handleVoiceCapture = () => {
    triggerHaptic(18);
    setError('');
    if (listening) {
      recRef.current?.stop();
      recRef.current = null;
      setListening(false);
      return;
    }
    setListening(true);
    recRef.current = startBrowserRecognition(language, {
      onFinal: (text) => {
        setListening(false);
        recRef.current = null;
        setComment((prev) => (prev ? `${prev} ${text}` : text));
        if (mode === 'rating') {
          const starMatch = text.match(/\b([1-5])\b/);
          if (starMatch) setStars(Number(starMatch[1]));
          else if (/paanch|پانچ|five|behtareen|بہترین/i.test(text)) setStars(5);
          else if (/chaar|چار|four|acha|اچھا/i.test(text)) setStars(4);
          else if (/teen|تین|three|theek/i.test(text)) setStars(3);
          else if (/do|دو|two/i.test(text)) setStars(2);
          else if (/ek|aik|ایک|one|bura|برا/i.test(text)) setStars(1);
        }
      },
      onError: (ur, en) => {
        setListening(false);
        recRef.current = null;
        setError(language === 'ur' ? ur : en);
      },
      onEnd: () => {
        setListening(false);
        recRef.current = null;
      },
    });
  };

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        stars: number;
        sentiment: SentimentLabel;
        flaggedLanguage: boolean;
        newStats: {
          avgRating: number;
          ratingCount: number;
          jobsCompleted: number;
          completionRate: number;
          noShows: number;
        };
        userFlagged: boolean;
        flagReason: string;
        replyUr: string;
        replyEn: string;
      }>('/api/agents/trust/rate', {
        method: 'POST',
        body: JSON.stringify({
          dealId: deal.id,
          targetUid,
          targetName,
          targetRole,
          stars,
          comment,
          wasNoShow,
          previousAvgRating: 4.5,
          previousRatingCount: 1,
          previousJobsCompleted: 1,
          previousNoShows: 0,
        }),
      });

      await saveImmutableRating({
        dealId: deal.id,
        fromUid: currentUid,
        toUid: targetUid,
        fromRole: currentRole,
        stars: res.stars,
        comment,
        sentiment: res.sentiment,
        flaggedLanguage: res.flaggedLanguage,
        newStats: res.newStats,
      });

      triggerHaptic([24, 30, 36]);
      speakText(language === 'ur' ? res.replyUr : res.replyEn, language);
      setResultMsg({
        titleUr: 'ریٹنگ محفوظ ہو گئی',
        titleEn: 'Rating Saved',
        bodyUr: res.replyUr,
        bodyEn: res.replyEn,
        flagged: res.userFlagged,
      });
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit rating');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) {
      setError(language === 'ur' ? 'براہ کرم مسئلہ بولیں یا لکھیں۔' : 'Please explain the issue by voice or text.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const statements: DisputeStatement[] = [
        {
          byUid: currentUid,
          byRole: currentRole,
          text: comment.trim(),
          createdAt: new Date().toISOString(),
        },
      ];

      const res = await apiFetch<{
        summaryUr: string;
        summaryEn: string;
        resolutionUr: string;
        resolutionEn: string;
        status: 'awaiting_other_party' | 'resolved' | 'escalated';
        userFlagged: boolean;
      }>('/api/agents/trust/dispute', {
        method: 'POST',
        body: JSON.stringify({
          dealId: deal.id,
          workerId: deal.workerId,
          workerName: deal.workerName,
          contractorId: deal.contractorId,
          contractorName: deal.contractorName,
          finalWage: deal.finalWage,
          statements,
          againstUid: targetUid,
          againstName: targetName,
          againstRole: targetRole,
        }),
      });

      await saveDisputeRecord({
        deal,
        filedByUid: currentUid,
        statements,
        summary: `${res.summaryUr} | ${res.summaryEn}`,
        resolution: `${res.resolutionUr} | ${res.resolutionEn}`,
        status: res.status,
      });

      triggerHaptic(20);
      speakText(language === 'ur' ? res.resolutionUr : res.resolutionEn, language);
      setResultMsg({
        titleUr: 'ٹرسٹ ایجنٹ کا مشورہ',
        titleEn: 'Trust Agent Summary',
        bodyUr: res.summaryUr,
        bodyEn: res.summaryEn,
        resolutionUr: res.resolutionUr,
        resolutionEn: res.resolutionEn,
        flagged: res.userFlagged,
      });
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit dispute');
    } finally {
      setSubmitting(false);
    }
  };

  const promptUr =
    mode === 'rating'
      ? `کام کیسا رہا؟ ${targetName} کو 1 سے 5 ستارے دیں اور چاہیں تو مختصر بات بولیں۔`
      : `کیا مسئلہ پیش آیا؟ ${targetName} کے ساتھ کام کے بارے میں آرام سے بولیں یا لکھیں۔`;

  const promptEn =
    mode === 'rating'
      ? `How did the job go? Rate ${targetName} from 1 to 5 stars and add an optional voice note.`
      : `What problem occurred with ${targetName}? Speak or write calmly for neutral Trust Agent mediation.`;

  const sheetTitle =
    mode === 'rating'
      ? language === 'ur'
        ? 'کام کیسا رہا؟'
        : 'Rate Job'
      : language === 'ur'
        ? 'مسئلہ بتائیں'
        : 'Report a Problem';

  return (
    <BottomSheet
      open
      onClose={onClose}
      title={sheetTitle}
      trailing={<SpeakButton text={language === 'ur' ? promptUr : promptEn} language={language} compact />}
      footer={
        resultMsg ? (
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[56px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98]"
          >
            {language === 'ur' ? 'ٹھیک ہے' : 'Done'}
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[54px] rounded-[16px] bg-white border border-[#292D3A]/15 text-[#292D3A] type-body font-medium active:scale-[0.98]"
            >
              {mode === 'rating'
                ? language === 'ur'
                  ? 'چھوڑیں'
                  : 'Skip'
                : language === 'ur'
                  ? 'منسوخ'
                  : 'Cancel'}
            </button>
            <button
              type="submit"
              form="rating-dispute-form"
              disabled={submitting}
              className={`min-h-[54px] rounded-[16px] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-50 ${
                mode === 'rating'
                  ? 'bg-[#5DF9C0] text-[#292D3A]'
                  : 'bg-[#3B1EFF] text-white'
              }`}
            >
              {submitting && (
                <Soundbars mode="loading" tone={mode === 'rating' ? 'charcoal' : 'white'} size="sm" />
              )}
              <span>
                {mode === 'rating'
                  ? language === 'ur'
                    ? 'محفوظ کریں'
                    : 'Submit'
                  : language === 'ur'
                    ? 'بھیجیں'
                    : 'Submit'}
              </span>
            </button>
          </div>
        )
      }
    >
      {resultMsg ? (
        <div className="space-y-5 text-center py-2">
          <div className="mx-auto w-20 h-20 rounded-full bg-[#5DF9C0] text-[#292D3A] flex items-center justify-center animate-mint-burst">
            <Check className="w-10 h-10" strokeWidth={2.5} />
          </div>

          <h4 className="type-heading text-[#292D3A]">
            {language === 'ur' ? resultMsg.titleUr : resultMsg.titleEn}
          </h4>

          <div className="p-4 rounded-[18px] bg-[#D7E8FA]/50 text-start space-y-3">
            <p className="type-body text-[#292D3A]">
              {language === 'ur' ? resultMsg.bodyUr : resultMsg.bodyEn}
            </p>
            {resultMsg.resolutionUr && (
              <p className="type-caption font-medium text-[#292D3A] pt-3 border-t border-[#292D3A]/10">
                {language === 'ur' ? resultMsg.resolutionUr : resultMsg.resolutionEn}
              </p>
            )}
            {resultMsg.flagged && (
              <p className="type-caption text-[#E5484D] bg-[#E5484D]/10 rounded-[12px] p-3">
                {language === 'ur'
                  ? 'حفاظتی جائزے کے لیے اس اکاؤنٹ کو ایڈمن ریویو کے لیے فلیگ کر دیا گیا ہے۔'
                  : 'Account flagged for admin review and paused from matching until cleared.'}
              </p>
            )}
          </div>
        </div>
      ) : (
        <form
          id="rating-dispute-form"
          onSubmit={mode === 'rating' ? handleSubmitRating : handleSubmitDispute}
          className="space-y-4"
        >
          <p className="type-body text-[#292D3A]/70">{language === 'ur' ? promptUr : promptEn}</p>

          {error && (
            <div role="alert" className="p-3.5 rounded-[14px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium">
              {error}
            </div>
          )}

          {/* 5 Responsive Star Buttons (never overflow narrow mobile widths) */}
          {mode === 'rating' && (
            <>
              <div className="grid grid-cols-5 gap-2 py-1">
                {[1, 2, 3, 4, 5].map((n) => {
                  const selected = n <= stars;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        triggerHaptic(12);
                        setStars(n);
                      }}
                      aria-label={`${n} stars`}
                      className={`h-[54px] w-full rounded-[14px] flex items-center justify-center active:scale-[0.96] transition-all ${
                        selected
                          ? 'bg-[#5DF9C0] text-[#292D3A]'
                          : 'bg-white border border-[#292D3A]/20 text-[#292D3A]/45'
                      }`}
                    >
                      <Star
                        className={`w-6 h-6 ${selected ? 'fill-[#292D3A] text-[#292D3A]' : ''}`}
                        strokeWidth={2}
                      />
                    </button>
                  );
                })}
              </div>

              {currentRole === 'contractor' && (
                <label className="flex items-center gap-3 p-3.5 rounded-[16px] bg-[#D7E8FA]/45 cursor-pointer min-h-[52px]">
                  <input
                    type="checkbox"
                    checked={wasNoShow}
                    onChange={(e) => setWasNoShow(e.target.checked)}
                    className="w-5 h-5 accent-[#E5484D] shrink-0"
                  />
                  <span className="type-caption font-medium text-[#292D3A]">
                    {language === 'ur' ? 'مزدور کام پر نہیں آیا (No-show)' : 'Worker did not show up (No-show)'}
                  </span>
                </label>
              )}
            </>
          )}

          {/* Mic Hero Capture for Voice Comment / Dispute Statement */}
          <div className="flex flex-col items-center gap-2.5 py-1">
            {listening && <Soundbars mode="listening" tone="ocean" size="md" />}
            <button
              type="button"
              onClick={handleVoiceCapture}
              aria-label={
                listening
                  ? language === 'ur'
                    ? 'روکیں'
                    : 'Stop listening'
                  : language === 'ur'
                    ? 'بول کر بیان کریں'
                    : 'Speak'
              }
              className={`w-16 h-16 rounded-full flex items-center justify-center active:scale-[0.96] transition-all ${
                listening ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-[#3B1EFF] text-white'
              }`}
            >
              {listening ? <Square className="w-6 h-6 fill-current" /> : <Mic className="w-7 h-7" strokeWidth={2} />}
            </button>
            <span className="type-caption text-[#292D3A]/65">
              {listening
                ? language === 'ur'
                  ? 'سن رہا ہوں... روکنے کے لیے دبائیں'
                  : 'Listening... tap to stop'
                : language === 'ur'
                  ? 'بول کر بیان کریں'
                  : 'Tap to speak'}
            </span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="trust-comment" className="block type-caption font-medium text-[#292D3A]">
              {mode === 'rating'
                ? language === 'ur'
                  ? 'تبصرہ (اختیاری)'
                  : 'Comment (optional)'
                : language === 'ur'
                  ? 'مسئلے کی تفصیل'
                  : 'Describe the problem'}
            </label>
            <textarea
              id="trust-comment"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={500}
              placeholder={
                mode === 'rating'
                  ? language === 'ur'
                    ? 'مثلاً وقت پر آئے اور کام اچھا کیا...'
                    : 'e.g. Arrived on time and did clean work...'
                  : language === 'ur'
                    ? 'مثلاً ادائیگی کم ملی یا وقت پر کام نہیں ہوا...'
                    : 'e.g. Payment issue or work stopped early...'
              }
              className="w-full p-3.5 rounded-[16px] bg-[#D7E8FA]/45 text-[#292D3A] type-body placeholder:text-[#292D3A]/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF] transition-all"
            />
          </div>
        </form>
      )}
    </BottomSheet>
  );
};
