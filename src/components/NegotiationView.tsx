import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  Lock,
  Minus,
  Plus,
  Send,
  Truck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  lockDealTransaction,
  persistNegotiationSnapshot,
  updateOfferStatus,
} from '../lib/firestoreData.ts';
import { speakText } from '../lib/voice.ts';
import { formatCombinedSkillLabels, getLocalizedCityName } from '../../shared/taxonomy.ts';
import { t } from '../../shared/i18n.ts';
import type {
  AppLanguage,
  DealDoc,
  DealTerms,
  NegotiationDoc,
  OfferDoc,
} from '../../shared/types.ts';
import { SpeakButton } from './SpeakButton.tsx';
import {
  AvatarInitials,
  formatWage,
  Soundbars,
  StatusChip,
  triggerHaptic,
} from './ui/DesignSystem.tsx';
import { VoiceInput } from './ui/VoiceField.tsx';

interface NegotiationApiResponse {
  negotiation: NegotiationDoc;
  agentPromptToWorkerUr: string;
  agentPromptToWorkerEn: string;
  agentPromptToContractorUr: string;
  agentPromptToContractorEn: string;
  dealLocked: boolean;
  noDeal: boolean;
  finalWage?: number;
  recommendNextWorker?: boolean;
}

interface NegotiationViewProps {
  offer: OfferDoc;
  role: 'worker' | 'contractor';
  currentUid: string;
  language: AppLanguage;
  workerPrivateMinWage?: number; // Passed ONLY when role === 'worker' from owner's own profile!
  defaultContractorMaxBudget?: number;
  demoSimulateWorker?: boolean;
  onDealLocked?: (deal: DealDoc) => void;
  onNoDeal?: () => void;
  onBack?: () => void;
}

export const NegotiationView: React.FC<NegotiationViewProps> = ({
  offer,
  role,
  currentUid,
  language,
  workerPrivateMinWage,
  defaultContractorMaxBudget,
  demoSimulateWorker = false,
  onDealLocked,
  onNoDeal,
  onBack,
}) => {
  const negotiationId = `neg_${offer.id}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

  // Contractor sets private max budget once before starting (NEVER exposed to worker!)
  const [needsContractorBudget, setNeedsContractorBudget] = useState(
    role === 'contractor' && !defaultContractorMaxBudget
  );
  const [privateBudgetInput, setPrivateBudgetInput] = useState<number>(
    defaultContractorMaxBudget || Math.round(offer.offeredWage * 1.15)
  );

  const [negotiation, setNegotiation] = useState<NegotiationDoc | null>(null);
  const [agentPromptUr, setAgentPromptUr] = useState('');
  const [agentPromptEn, setAgentPromptEn] = useState('');
  const [counterWage, setCounterWage] = useState<number>(offer.offeredWage);
  const [terms, setTerms] = useState<DealTerms>({
    startTime: offer.startTime || '08:00',
    mealIncluded: false,
    transportIncluded: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replyText, setReplyText] = useState('');
  const [lockedDeal, setLockedDeal] = useState<DealDoc | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const isConfirmed = negotiation?.status === 'confirmed' || Boolean(lockedDeal);
  const isNoDeal = negotiation?.status === 'no_deal' || negotiation?.status === 'declined';

  // Live call-style elapsed timer during active negotiation
  useEffect(() => {
    if (needsContractorBudget || isConfirmed || isNoDeal) return;
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [needsContractorBudget, isConfirmed, isNoDeal]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const syncFromResponse = async (res: NegotiationApiResponse) => {
    setNegotiation(res.negotiation);
    setCounterWage(res.negotiation.currentOffer);
    setTerms(res.negotiation.terms);
    const pUr = role === 'worker' ? res.agentPromptToWorkerUr : res.agentPromptToContractorUr;
    const pEn = role === 'worker' ? res.agentPromptToWorkerEn : res.agentPromptToContractorEn;
    setAgentPromptUr(pUr);
    setAgentPromptEn(pEn);

    // Sync sanitized negotiation snapshot to Firestore (NO private limits ever written!)
    try {
      await persistNegotiationSnapshot({
        ...res.negotiation,
        id: negotiationId,
      });
    } catch {
      // non-fatal during demo simulation if offer belongs to demo worker
    }

    if (res.dealLocked && res.finalWage) {
      try {
        const { deal } = await lockDealTransaction({
          offer,
          finalWage: res.finalWage,
          terms: res.negotiation.terms,
          actorUid: currentUid,
        });
        triggerHaptic([30, 40, 50]);
        setLockedDeal(deal);
        speakText(language === 'ur' ? pUr : pEn, language);
        onDealLocked?.(deal);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Deal lock transaction failed');
      }
    } else if (res.noDeal) {
      try {
        await updateOfferStatus(offer.id, res.negotiation.status === 'declined' ? 'declined' : 'no_deal');
      } catch {
        // ignore if already updated
      }
      speakText(language === 'ur' ? pUr : pEn, language);
    }
  };

  const beginSession = async (contractorMaxBudget?: number) => {
    setBusy(true);
    setError('');
    try {
      try {
        if (offer.status === 'invited') {
          await updateOfferStatus(offer.id, 'negotiating');
        }
      } catch {
        // ignore
      }

      const res = await apiFetch<NegotiationApiResponse>('/api/agents/negotiation/start', {
        method: 'POST',
        body: JSON.stringify({
          negotiationId,
          offerId: offer.id,
          jobId: offer.jobId,
          workerId: offer.workerId,
          workerName: offer.workerName,
          contractorId: offer.contractorId,
          contractorName: offer.contractorName,
          offeredWage: offer.offeredWage,
          startTime: offer.startTime,
          date: offer.date,
          // Strictly send ONLY this role's own private limit!
          ...(role === 'contractor' ? { contractorMaxBudget: contractorMaxBudget ?? privateBudgetInput } : {}),
          ...(role === 'worker' && workerPrivateMinWage ? { workerMinWage: workerPrivateMinWage } : {}),
        }),
      });
      setNeedsContractorBudget(false);
      await syncFromResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start negotiation');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!needsContractorBudget && !negotiation) {
      void beginSession(defaultContractorMaxBudget);
    }
  }, [needsContractorBudget]);

  const sendTurn = async (params: {
    utterance: string;
    directAction?: 'accept' | 'reject' | 'counter';
    directWage?: number;
  }) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<NegotiationApiResponse>('/api/agents/negotiation/step', {
        method: 'POST',
        body: JSON.stringify({
          negotiationId,
          role,
          utterance: params.utterance,
          directAction: params.directAction,
          directWage: params.directWage,
          termsPatch: terms,
          jobDate: offer.date,
          ...(role === 'worker' && workerPrivateMinWage ? { workerMinWage: workerPrivateMinWage } : {}),
        }),
      });
      await syncFromResponse(res);

      // In Demo Mode or when negotiating with a seeded demo worker, trigger simulated worker response
      if (
        role === 'contractor' &&
        (demoSimulateWorker || offer.isDemoWorker) &&
        res.negotiation.status === 'active'
      ) {
        const simRes = await apiFetch<NegotiationApiResponse>('/api/agents/negotiation/demo-worker-turn', {
          method: 'POST',
          body: JSON.stringify({
            negotiationId,
            jobDate: offer.date,
          }),
        });
        await syncFromResponse(simRes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Negotiation step failed');
    } finally {
      setBusy(false);
    }
  };

  /* ================= PRE-SESSION: PRIVATE MAX BUDGET SHEET (CONTRACTOR) ================= */
  if (needsContractorBudget) {
    return (
      <div className="bg-white rounded-[28px] p-6 space-y-6 shadow-sheet animate-card-in">
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-full bg-[#3B1EFF]/10 text-[#3B1EFF] flex items-center justify-center shrink-0">
            <Lock className="w-6 h-6" strokeWidth={2} />
          </div>
          <div className="space-y-1">
            <h3 className="type-heading text-[#292D3A]">
              {language === 'ur' ? 'آپ کا خفیہ زیادہ سے زیادہ بجٹ' : 'Your Private Maximum Budget'}
            </h3>
            <p className="type-caption text-[#292D3A]/65">
              {language === 'ur'
                ? 'یہ حد صرف سرور پر محفوظ رہے گی، مزدور کو کبھی نہیں دکھائی جائے گی۔'
                : 'Kept strictly server-side. Never shown to the worker.'}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 bg-[#D7E8FA]/50 rounded-[20px] p-4">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setPrivateBudgetInput((v) => Math.max(800, v - 100));
            }}
            className="min-h-[56px] min-w-[56px] rounded-[16px] bg-white text-[#292D3A] border border-[#292D3A]/10 flex items-center justify-center active:scale-[0.98] transition-transform"
            aria-label="Decrease budget"
          >
            <Minus className="w-5 h-5" strokeWidth={2} />
          </button>
          <div className="text-center">
            <div className="type-display text-[#292D3A] tabular-nums">
              {formatWage(privateBudgetInput, language)}
            </div>
            <div className="type-caption text-[#292D3A]/65">
              {language === 'ur' ? 'زیادہ سے زیادہ روزانہ بجٹ' : 'Max daily budget'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setPrivateBudgetInput((v) => Math.min(25000, v + 100));
            }}
            className="min-h-[56px] min-w-[56px] rounded-[16px] bg-white text-[#292D3A] border border-[#292D3A]/10 flex items-center justify-center active:scale-[0.98] transition-transform"
            aria-label="Increase budget"
          >
            <Plus className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        <VoiceInput
          id="private-budget-voice"
          label={language === 'ur' ? 'یا بول کر / لکھ کر بجٹ درج کریں (PKR)' : 'Or speak / type max budget (PKR)'}
          promptText={language === 'ur' ? 'اپنا زیادہ سے زیادہ روزانہ بجٹ روپے میں بولیں یا لکھیں' : 'Speak or enter your maximum daily budget'}
          voiceMode="number"
          dir="ltr"
          value={privateBudgetInput > 0 ? String(privateBudgetInput) : ''}
          onChange={(v) => {
            const num = Number(v.replace(/[^\d]/g, ''));
            if (Number.isFinite(num)) setPrivateBudgetInput(Math.min(25000, num));
          }}
          language={language}
          placeholder="3800"
        />

        <button
          type="button"
          disabled={busy}
          onClick={() => void beginSession(privateBudgetInput)}
          className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform disabled:opacity-50"
        >
          {busy && <Soundbars mode="loading" tone="white" size="sm" />}
          <span>{language === 'ur' ? 'مذاکرات شروع کریں' : 'Start AI Negotiation'}</span>
        </button>
      </div>
    );
  }

  /* ================= CELEBRATORY DEAL LOCKED STATE (COOL WHITE + MINT CHECK BURST) ================= */
  if (isConfirmed) {
    const finalAmount = lockedDeal?.finalWage || negotiation?.currentOffer || offer.offeredWage;
    return (
      <div className="bg-white rounded-[28px] p-6 space-y-6 text-center shadow-sheet animate-card-in">
        <div className="mx-auto w-24 h-24 rounded-full bg-[#5DF9C0] text-[#292D3A] flex items-center justify-center animate-mint-burst">
          <Check className="w-12 h-12" strokeWidth={2.5} />
        </div>

        <div className="space-y-1">
          <h3 className="type-title text-[#292D3A]">
            {language === 'ur' ? 'ڈیل پکی!' : 'Deal pakki!'}
          </h3>
          <p className="type-caption text-[#292D3A]/65">
            {language === 'ur'
              ? 'دونوں فریق کو تصدیق بھیج دی گئی ہے۔'
              : 'Confirmed for both sides.'}
          </p>
        </div>

        <div className="py-4 px-5 rounded-[20px] bg-[#D7E8FA]/60 inline-block">
          <div className="type-caption text-[#292D3A]/65">
            {language === 'ur' ? 'حتمی دیہاڑی' : 'Final Daily Wage'}
          </div>
          <div className="type-display text-[#292D3A] tabular-nums mt-1">
            {formatWage(finalAmount, language)}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-start bg-[#D7E8FA]/35 rounded-[20px] p-4 type-caption">
          <div>
            <div className="text-[#292D3A]/65">{language === 'ur' ? 'فریق' : 'With'}</div>
            <div className="font-medium text-[#292D3A]">
              {role === 'contractor' ? offer.workerName : offer.contractorName}
            </div>
          </div>
          <div>
            <div className="text-[#292D3A]/65">{language === 'ur' ? 'تاریخ اور وقت' : 'Date & Time'}</div>
            <div className="font-medium text-[#292D3A] tabular-nums">
              {offer.date} · {terms.startTime}
            </div>
          </div>
          <div>
            <div className="text-[#292D3A]/65">{t('cityLabel', language)}</div>
            <div className="font-medium text-[#292D3A]">
              {offer.address || offer.localityHint
                ? `${offer.address || offer.localityHint}, ${getLocalizedCityName(offer.city, language, offer.province)}`
                : getLocalizedCityName(offer.city, language, offer.province)}
            </div>
          </div>
          <div>
            <div className="text-[#292D3A]/65">{language === 'ur' ? 'شرائط' : 'Terms'}</div>
            <div className="font-medium text-[#292D3A]">
              {terms.mealIncluded ? (language === 'ur' ? 'کھانا شامل' : 'Meal') : (language === 'ur' ? 'کھانا نہیں' : 'No meal')} ·{' '}
              {terms.transportIncluded ? (language === 'ur' ? 'کرایہ شامل' : 'Transport') : (language === 'ur' ? 'کرایہ نہیں' : 'No transport')}
            </div>
          </div>
        </div>

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98] transition-transform"
          >
            {language === 'ur' ? 'تفصیل دیکھیں' : 'Details dekhein'}
          </button>
        )}
      </div>
    );
  }

  /* ================= NO-DEAL POLITE CLOSURE ================= */
  if (isNoDeal) {
    return (
      <div className="bg-white rounded-[28px] p-6 space-y-5 shadow-sheet animate-card-in">
        <div className="flex items-center justify-between gap-3">
          <StatusChip status="no_deal" language={language} />
          <span className="type-caption text-[#292D3A]/65 tabular-nums">
            {offer.localityHint ? `${offer.localityHint}, ` : ''}
            {getLocalizedCityName(offer.city, language, offer.province)}
          </span>
        </div>

        <div className="space-y-1">
          <h3 className="type-heading text-[#292D3A]">
            {language === 'ur' ? 'اس بار معاملہ طے نہیں ہو سکا' : 'No Deal Reached'}
          </h3>
          <p className="type-body text-[#292D3A]/65">
            {language === 'ur' ? agentPromptUr : agentPromptEn}
          </p>
        </div>

        {onNoDeal && (
          <button
            type="button"
            onClick={onNoDeal}
            className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <UserCheck className="w-5 h-5" strokeWidth={2} />
            <span>
              {role === 'contractor'
                ? language === 'ur'
                  ? 'اگلا بہترین مزدور دیکھیں'
                  : 'Offer Next Ranked Worker'
                : language === 'ur'
                  ? 'دوسرے آفرز دیکھیں'
                  : 'Back to Offers'}
            </span>
          </button>
        )}
      </div>
    );
  }

  /* ================= ACTIVE DARK CHARCOAL NEGOTIATION SCREEN ================= */
  const transcriptLines = (negotiation?.rounds || []).map((r, idx) => ({
    id: `${negotiation?.id}_${idx}_${r.timestamp}`,
    speaker: (r.speaker === 'worker' || r.speaker === 'contractor' ? 'user' : 'agent') as 'user' | 'agent',
    textUr: r.messageUr,
    textEn: r.messageEn,
  }));

  const currentAmount = negotiation?.currentOffer || offer.offeredWage;
  const previousOffers = (negotiation?.rounds || [])
    .map((r) => r.proposedWage)
    .filter((w, i, arr) => w && w !== currentAmount && arr.indexOf(w) === i)
    .slice(-2);

  const otherPartyName = role === 'contractor' ? offer.workerName : offer.contractorName;
  const offerCityLabel = getLocalizedCityName(offer.city, language, offer.province);

  return (
    <div className="bg-[#292D3A] text-white rounded-[28px] p-5 sm:p-6 space-y-6 shadow-sheet animate-card-in">
      {/* Top Call Bar: Other party, live timer, status chip */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <AvatarInitials name={otherPartyName || 'E Mazdoor Agent'} size="sm" dark />
          <div className="min-w-0">
            <h3 className="type-heading text-white truncate">{otherPartyName}</h3>
            <div className="type-caption text-white/65 truncate">
              {formatCombinedSkillLabels([offer.skill], offer.customSkills, language)} ·{' '}
              {offer.localityHint ? `${offer.localityHint}, ` : ''}
              {offerCityLabel}
            </div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <StatusChip status="negotiating" language={language} onDark />
          <div className="type-caption text-white/65 tabular-nums">
            {formatTimer(elapsedSec)} · {language === 'ur' ? `راؤنڈ ${negotiation?.roundCount || 1}/3` : `R${negotiation?.roundCount || 1}/3`}
          </div>
        </div>
      </div>

      {/* Center Hero: Faded Previous Offers + Giant White Display Current Offer with Mint Underline */}
      <div className="py-4 text-center space-y-2 border-y border-white/10">
        {previousOffers.length > 0 && (
          <div className="flex items-center justify-center gap-3 type-caption text-white/45 tabular-nums">
            {previousOffers.map((w, i) => (
              <span key={i} className="line-through">
                {formatWage(w, language)}
              </span>
            ))}
          </div>
        )}

        <div className="inline-flex flex-col items-center">
          <div className="type-display text-white tabular-nums">
            {formatWage(currentAmount, language)}
          </div>
          <div className="h-[4px] w-28 rounded-full bg-[#5DF9C0] mt-2" />
        </div>

        {/* Negotiable terms chips */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-3">
          <span className="min-h-[40px] px-3 rounded-full bg-white/10 text-white/85 type-caption inline-flex items-center gap-1.5 tabular-nums">
            <Clock className="w-4 h-4" strokeWidth={2} />
            <span>{terms.startTime}</span>
          </span>
          <button
            type="button"
            onClick={() => setTerms((prev) => ({ ...prev, mealIncluded: !prev.mealIncluded }))}
            className={`min-h-[40px] px-3.5 rounded-full type-caption font-medium inline-flex items-center gap-1.5 active:scale-[0.98] transition-all ${
              terms.mealIncluded ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-white/10 text-white/85'
            }`}
          >
            <Coffee className="w-4 h-4" strokeWidth={2} />
            <span>
              {language === 'ur'
                ? terms.mealIncluded
                  ? 'کھانا شامل'
                  : 'کھانا شامل؟'
                : terms.mealIncluded
                  ? 'Meal included'
                  : 'Add meal?'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTerms((prev) => ({ ...prev, transportIncluded: !prev.transportIncluded }))}
            className={`min-h-[40px] px-3.5 rounded-full type-caption font-medium inline-flex items-center gap-1.5 active:scale-[0.98] transition-all ${
              terms.transportIncluded ? 'bg-[#5DF9C0] text-[#292D3A]' : 'bg-white/10 text-white/85'
            }`}
          >
            <Truck className="w-4 h-4" strokeWidth={2} />
            <span>
              {language === 'ur'
                ? terms.transportIncluded
                  ? 'کرایہ شامل'
                  : 'کرایہ شامل؟'
                : terms.transportIncluded
                  ? 'Transport included'
                  : 'Add transport?'}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-[16px] bg-[#E5484D]/20 text-white type-caption">
          {error}
        </div>
      )}

      {/* Agent Message + Recent Rounds + Inline Voice/Text Reply */}
      <div className="rounded-[20px] bg-white/[0.07] border border-white/10 p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Soundbars mode={busy ? 'thinking' : 'idle'} tone="mint" size="sm" />
              <span className="type-micro text-[#5DF9C0] font-medium">
                {language === 'ur' ? 'مذاکرات ایجنٹ' : 'Negotiation Agent'}
              </span>
            </div>
            <p className="type-body text-white">
              {language === 'ur'
                ? agentPromptUr || 'بات چیت شروع ہو رہی ہے...'
                : agentPromptEn || 'Starting negotiation...'}
            </p>
          </div>
          <SpeakButton
            text={language === 'ur' ? agentPromptUr : agentPromptEn}
            language={language}
            compact
            onDark
          />
        </div>

        {transcriptLines.length > 0 && (
          <div className="space-y-2 max-h-36 overflow-y-auto pt-2 border-t border-white/10">
            {transcriptLines.slice(-4).map((line) => (
              <div
                key={line.id}
                className={`flex ${line.speaker === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] px-3.5 py-2 rounded-[14px] type-caption ${
                    line.speaker === 'user'
                      ? 'bg-[#3B1EFF] text-white'
                      : 'bg-white/12 text-white/90'
                  }`}
                >
                  {language === 'ur' ? line.textUr : line.textEn}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Quick Reply Chips */}
        <div className="flex flex-wrap gap-2">
          {[
            { labelUr: 'ہاں، ڈن ہے', labelEn: 'Haan, done', text: 'Haan, done hai' },
            {
              labelUr: '200 روپے بڑھا دیں',
              labelEn: '+PKR 200',
              text: `${currentAmount + 200} rupay kar dein`,
            },
            {
              labelUr: 'کھانا شامل کر دیں',
              labelEn: 'Include meal',
              text: 'Khana shamil kar dein toh done hai',
            },
          ].map((qr) => (
            <button
              key={qr.text}
              type="button"
              disabled={busy}
              onClick={() => void sendTurn({ utterance: qr.text })}
              className="min-h-[40px] px-3.5 rounded-full bg-white/12 text-white type-caption font-medium active:scale-[0.97] disabled:opacity-45"
            >
              {language === 'ur' ? qr.labelUr : qr.labelEn}
            </button>
          ))}
        </div>

        {/* Inline Voice + Text Reply Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const txt = replyText.trim();
            if (!txt || busy) return;
            setReplyText('');
            void sendTurn({ utterance: txt });
          }}
        >
          <VoiceInput
            variant="dark"
            value={replyText}
            onChange={setReplyText}
            language={language}
            disabled={busy}
            promptText={language === 'ur' ? 'اپنا جواب یا نیا ریٹ بولیں یا لکھیں' : 'Speak or type your reply or counter offer'}
            placeholder={
              language === 'ur'
                ? 'جواب بولیں یا لکھیں (مثلاً 3500 روپے کر دیں)...'
                : 'Speak or type reply (e.g. 3500 rupay)...'
            }
            trailingAction={
              <button
                type="submit"
                disabled={busy || !replyText.trim()}
                aria-label="Send reply"
                className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[#5DF9C0] text-[#292D3A] flex items-center justify-center shrink-0 disabled:opacity-45 active:scale-[0.96]"
              >
                <Send className="w-5 h-5" strokeWidth={2} />
              </button>
            }
          />
        </form>
      </div>

      {/* Counter Offer +/- 100 Stepper */}
      <div className="rounded-[20px] bg-white/8 border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setCounterWage((w) => Math.max(800, w - 100));
            }}
            className="min-h-[56px] min-w-[56px] rounded-[16px] bg-white/10 text-white flex items-center justify-center active:scale-[0.98] transition-transform"
            aria-label="Decrease offer by 100"
          >
            <Minus className="w-5 h-5" strokeWidth={2} />
          </button>
          <span className="type-heading text-white tabular-nums px-2">
            {formatWage(counterWage, language)}
          </span>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setCounterWage((w) => Math.min(25000, w + 100));
            }}
            className="min-h-[56px] min-w-[56px] rounded-[16px] bg-white/10 text-white flex items-center justify-center active:scale-[0.98] transition-transform"
            aria-label="Increase offer by 100"
          >
            <Plus className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void sendTurn({
              utterance: `${counterWage} روپے کر دیں`,
              directAction: 'counter',
              directWage: counterWage,
            })
          }
          className="min-h-[56px] px-5 rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium active:scale-[0.98] transition-transform disabled:opacity-45"
        >
          {language === 'ur' ? 'نیا ریٹ بھیجیں' : 'Counter'}
        </button>
      </div>

      {/* Bottom Thumb-Zone Primary Pair: Haan, done (Mint) & Nahi (White outline) */}
      <div className="grid grid-cols-2 gap-3 pt-1">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            triggerHaptic(20);
            void sendTurn({
              utterance: language === 'ur' ? 'ہاں، ڈن ہے' : 'Yes, done',
              directAction: 'accept',
            });
          }}
          className="min-h-[64px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-45"
        >
          <CheckCircle2 className="w-6 h-6" strokeWidth={2} />
          <span>{language === 'ur' ? 'ہاں، ڈن' : 'Haan, done'}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            triggerHaptic(16);
            void sendTurn({
              utterance: language === 'ur' ? 'نہیں' : 'No, decline',
              directAction: 'reject',
            });
          }}
          className="min-h-[64px] rounded-[16px] bg-transparent border border-white/35 text-white type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-45"
        >
          <XCircle className="w-6 h-6" strokeWidth={2} />
          <span>{language === 'ur' ? 'نہیں' : 'Nahi'}</span>
        </button>
      </div>
    </div>
  );
};
