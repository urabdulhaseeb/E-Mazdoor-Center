import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Compass,
  HardHat,
  MessageSquare,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { speakText } from '../lib/voice.ts';
import { getLocalizedCityName } from '../../shared/taxonomy.ts';
import { formatWageRange, scoreListingForWorker } from '../../shared/marketplace.ts';
import type {
  AppLanguage,
  JobDoc,
  NegotiationDoc,
  OfferDoc,
  PublicWorkerCard,
} from '../../shared/types.ts';
import {
  AppBrandIcon,
  AvatarInitials,
  formatWage,
  Soundbars,
  StatusChip,
  triggerHaptic,
} from './ui/DesignSystem.tsx';
import { VoiceInput } from './ui/VoiceField.tsx';

interface NegApiResp {
  negotiation: NegotiationDoc;
  agentPromptToWorkerUr: string;
  agentPromptToWorkerEn: string;
  agentPromptToContractorUr: string;
  agentPromptToContractorEn: string;
  dealLocked: boolean;
  noDeal: boolean;
  finalWage?: number;
}

interface DemoApplicant {
  id: string;
  workerId: string;
  workerName: string;
  jobId: string;
  jobTitle: string;
  matchScore: number;
  reasonUr: string;
  reasonEn: string;
  note: string;
}

interface DemoChatMsg {
  id: string;
  sender: 'worker' | 'contractor' | 'system';
  text: string;
  masked?: boolean;
  warning?: string;
}

interface DemoSplitNegotiationProps {
  language: AppLanguage;
  currentUid: string;
  currentName: string;
  initialOffer?: OfferDoc | null;
  initialBudget?: number;
  onClose: () => void;
}

export const DemoSplitNegotiation: React.FC<DemoSplitNegotiationProps> = ({
  language,
  currentUid,
  currentName,
  initialOffer,
  initialBudget,
  onClose,
}) => {
  const [demoTab, setDemoTab] = useState<'negotiation' | 'marketplace'>('negotiation');
  const [workers, setWorkers] = useState<PublicWorkerCard[]>([]);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>(initialOffer?.workerId || 'demo_worker_01');
  const [offeredWage, setOfferedWage] = useState<number>(initialOffer?.offeredWage || 3300);
  const [contractorMaxBudget, setContractorMaxBudget] = useState<number>(initialBudget || 3800);

  const [negotiationId, setNegotiationId] = useState<string>('');
  const [negotiation, setNegotiation] = useState<NegotiationDoc | null>(null);
  const [contractorPrompt, setContractorPrompt] = useState('');
  const [workerPrompt, setWorkerPrompt] = useState('');
  const [contractorInput, setContractorInput] = useState('');
  const [workerInput, setWorkerInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Phase 2: Live Marketplace Demo state
  const [seededListings, setSeededListings] = useState<JobDoc[]>([]);
  const [pendingNewListings, setPendingNewListings] = useState<JobDoc[]>([]);
  const [demoApplicants, setDemoApplicants] = useState<DemoApplicant[]>([]);
  const [mktBusy, setMktBusy] = useState(false);
  const [mktBanner, setMktBanner] = useState<{ tone: 'mint' | 'ocean' | 'red'; text: string } | null>(null);
  const [activeChatJob, setActiveChatJob] = useState<JobDoc | null>(null);
  const [demoChatMessages, setDemoChatMessages] = useState<DemoChatMsg[]>([]);
  const [demoChatInput, setDemoChatInput] = useState('');

  useEffect(() => {
    void apiFetch<{ workers: PublicWorkerCard[] }>('/api/workers/seeded')
      .then((r) => setWorkers(r.workers))
      .catch(() => {});
    void apiFetch<{ listings: JobDoc[] }>('/api/marketplace/seeded')
      .then((r) => setSeededListings((r.listings || []).slice(0, 4)))
      .catch(() => {});
  }, []);

  const selectedWorker = workers.find((w) => w.uid === selectedWorkerId) || workers[0];

  const startDemoSession = async (overrideWorkerId?: string, overrideOffer?: number, overrideMax?: number) => {
    const wId = overrideWorkerId || selectedWorkerId;
    const wObj = workers.find((w) => w.uid === wId) || selectedWorker;
    const offWage = overrideOffer ?? offeredWage;
    const maxB = overrideMax ?? contractorMaxBudget;

    const negId = `demo_neg_${Date.now()}`;
    setNegotiationId(negId);
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<NegApiResp>('/api/agents/negotiation/start', {
        method: 'POST',
        body: JSON.stringify({
          negotiationId: negId,
          offerId: initialOffer?.id || `demo_offer_${Date.now()}`,
          jobId: initialOffer?.jobId || 'demo_job',
          workerId: wObj?.uid || wId,
          workerName: wObj?.displayName || 'Muhammad Tariq',
          contractorId: currentUid,
          contractorName: currentName,
          offeredWage: offWage,
          startTime: '08:00',
          date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
          contractorMaxBudget: maxB,
          // workerMinWage NEVER sent from browser — server resolves seeded worker's private minimum
        }),
      });
      setNegotiation(res.negotiation);
      setContractorPrompt(language === 'ur' ? res.agentPromptToContractorUr : res.agentPromptToContractorEn);
      setWorkerPrompt(language === 'ur' ? res.agentPromptToWorkerUr : res.agentPromptToWorkerEn);
      speakText(language === 'ur' ? res.agentPromptToWorkerUr : res.agentPromptToWorkerEn, language);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo start failed');
    } finally {
      setBusy(false);
    }
  };

  const sendSideTurn = async (
    role: 'contractor' | 'worker',
    utterance: string,
    directAction?: 'accept' | 'reject' | 'counter',
    directWage?: number
  ) => {
    if (!negotiationId) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<NegApiResp>('/api/agents/negotiation/step', {
        method: 'POST',
        body: JSON.stringify({
          negotiationId,
          role,
          utterance,
          directAction,
          directWage,
        }),
      });
      setNegotiation(res.negotiation);
      setContractorPrompt(language === 'ur' ? res.agentPromptToContractorUr : res.agentPromptToContractorEn);
      setWorkerPrompt(language === 'ur' ? res.agentPromptToWorkerUr : res.agentPromptToWorkerEn);
      if (res.dealLocked) triggerHaptic([24, 30, 40]);
      if (res.dealLocked || res.noDeal) {
        speakText(language === 'ur' ? res.agentPromptToContractorUr : res.agentPromptToContractorEn, language);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Turn failed');
    } finally {
      setBusy(false);
    }
  };

  const triggerSimulatedWorker = async () => {
    if (!negotiationId) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<NegApiResp>('/api/agents/negotiation/demo-worker-turn', {
        method: 'POST',
        body: JSON.stringify({ negotiationId }),
      });
      setNegotiation(res.negotiation);
      setContractorPrompt(language === 'ur' ? res.agentPromptToContractorUr : res.agentPromptToContractorEn);
      setWorkerPrompt(language === 'ur' ? res.agentPromptToWorkerUr : res.agentPromptToWorkerEn);
      if (res.dealLocked) triggerHaptic([24, 30, 40]);
      speakText(language === 'ur' ? res.agentPromptToContractorUr : res.agentPromptToContractorEn, language);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulated worker turn failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePublishDemoListing = async (kind: 'urgent' | 'scam_test') => {
    setMktBusy(true);
    setMktBanner(null);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const title =
      kind === 'urgent'
        ? 'Urgent Electrician for 2-Day Flat Wiring'
        : 'High Pay Helper — Send 500 Registration Fee First';
    const description =
      kind === 'urgent'
        ? 'Need experienced electrician tomorrow morning near Model Town, Lahore. Lunch and tools provided.'
        : 'Call 0300-1234567 and send advance registration fee on JazzCash before joining.';
    const wageMin = kind === 'urgent' ? 3200 : 12000;
    const wageMax = kind === 'urgent' ? 4000 : 15000;

    try {
      const [hintRes, trustRes] = await Promise.all([
        apiFetch<{ hintUr: string; hintEn: string }>('/api/agents/listing-assistant', {
          method: 'POST',
          body: JSON.stringify({
            mode: 'draft_check',
            draft: {
              title,
              skills: [kind === 'urgent' ? 'electrician' : 'helper'],
              headcount: 2,
              city: 'Lahore',
              province: 'punjab',
              localityHint: 'Model Town',
              address: 'House 14, Street 4, Block G, Model Town, Lahore',
              wageType: 'daily',
              wageMin,
              wageMax,
              urgency: kind === 'urgent' ? 'urgent' : 'standard',
              startDate: tomorrow,
              description,
            },
            language,
          }),
        }),
        apiFetch<{
          riskFlag: 'none' | 'low' | 'medium' | 'high';
          riskReason: string;
          shouldHide: boolean;
          maskedContact: boolean;
          warningUr?: string;
          warningEn?: string;
          cleanTitle: string;
          cleanDescription: string;
        }>('/api/agents/trust/scan-listing', {
          method: 'POST',
          body: JSON.stringify({
            jobId: `demo_live_${Date.now()}`,
            title,
            description,
            wageMin,
            wageMax,
            wageType: 'daily',
            actorName: currentName,
          }),
        }),
      ]);

      if (trustRes.shouldHide || trustRes.riskFlag === 'high') {
        triggerHaptic([30, 40, 30]);
        setMktBanner({
          tone: 'red',
          text:
            language === 'ur'
              ? `Trust Agent نے مشکوک اشتہار خودکار طور پر چھپا دیا: ${trustRes.warningUr || trustRes.riskReason}`
              : `Trust Agent auto-hid suspicious listing: ${trustRes.warningEn || trustRes.riskReason}`,
        });
        return;
      }

      const newJob: JobDoc = {
        id: `demo_live_${Date.now()}`,
        contractorId: currentUid,
        contractorName: currentName,
        contractorRating: 4.8,
        contractorJobsCompleted: 6,
        contractorVerified: true,
        title: trustRes.cleanTitle || title,
        description: trustRes.cleanDescription || description,
        skill: 'electrician',
        skills: ['electrician'],
        headcount: 2,
        filledCount: 0,
        city: 'Lahore',
        cityId: 'lahore',
        province: 'punjab',
        localityHint: 'Model Town',
        address: '',
        showFullAddressPublic: false,
        date: tomorrow,
        startDate: tomorrow,
        startTime: '08:30',
        durationDays: 2,
        durationValue: 2,
        durationUnit: 'day',
        offeredWage: 3600,
        wageType: 'daily',
        wageMin,
        wageMax,
        extras: { meals: true, transport: false, tools: true, accommodation: false },
        urgency: 'urgent',
        notes: trustRes.cleanDescription || description,
        invitedWorkerIds: [],
        viewsCount: 1,
        interestedCount: 0,
        status: 'open',
        riskFlag: trustRes.riskFlag,
        isDemo: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setPendingNewListings((prev) => [newJob, ...prev]);
      triggerHaptic([16, 20]);
      setMktBanner({
        tone: 'mint',
        text:
          language === 'ur'
            ? `اشتہار شائع ہو گیا! ${hintRes.hintUr} — نیچے مزدور فیڈ میں نیا بٹن دیکھیں۔`
            : `Listing published! ${hintRes.hintEn} — tap the floating pill in the worker feed below.`,
      });
    } catch (err) {
      setMktBanner({
        tone: 'red',
        text: err instanceof Error ? err.message : 'Demo listing failed',
      });
    } finally {
      setMktBusy(false);
    }
  };

  const handleWorkerApplyDemo = (job: JobDoc) => {
    const worker = selectedWorker || {
      uid: 'demo_worker_01',
      displayName: 'Muhammad Tariq',
      skills: ['electrician', 'mason'] as JobDoc['skill'][],
      experienceYears: 6,
      city: 'Lahore',
      cityId: 'lahore',
      province: 'punjab' as const,
      localityHint: 'Model Town',
      availability: ['today', 'tomorrow'],
      avgRating: 4.8,
      ratingCount: 19,
      jobsCompleted: 22,
      completionRate: 96,
      noShows: 0,
      isAvailable: true,
      flagged: false,
      updatedAt: new Date().toISOString(),
    };

    const fit = scoreListingForWorker(job, {
      ...worker,
      wageMin: 3000,
      wageMax: 3800,
    });

    if (!demoApplicants.some((a) => a.jobId === job.id && a.workerId === worker.uid)) {
      setDemoApplicants((prev) => [
        {
          id: `${job.id}_${worker.uid}`,
          workerId: worker.uid,
          workerName: worker.displayName,
          jobId: job.id,
          jobTitle: job.title || `${job.skill} — ${getLocalizedCityName(job.city, language, job.province)}`,
          matchScore: fit.score,
          reasonUr: fit.reasonUr,
          reasonEn: fit.reasonEn,
          note: 'Main tayyar hoon, kal subah 8:30 par pahunch jaunga.',
        },
        ...prev,
      ]);
      setSeededListings((prev) =>
        prev.map((item) =>
          item.id === job.id ? { ...item, interestedCount: (item.interestedCount || 0) + 1 } : item
        )
      );
    }

    setActiveChatJob(job);
    setDemoChatMessages([
      {
        id: `sys_${Date.now()}`,
        sender: 'system',
        text:
          language === 'ur'
            ? `${worker.displayName} نے اس کام میں دلچسپی ظاہر کی۔`
            : `${worker.displayName} expressed interest in this listing.`,
      },
      {
        id: `w_${Date.now() + 1}`,
        sender: 'worker',
        text: 'Main tayyar hoon, kal subah 8:30 par pahunch jaunga.',
      },
    ]);
    triggerHaptic([18, 22]);
  };

  const handleSendDemoChatMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !activeChatJob) return;
    setMktBusy(true);
    try {
      const scan = await apiFetch<{
        cleanText: string;
        masked: boolean;
        flagged: boolean;
        warningUr?: string;
        warningEn?: string;
      }>('/api/agents/trust/scan-message', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: `demo_conv_${activeChatJob.id}`,
          text: trimmed,
          messageIndex: demoChatMessages.filter((m) => m.sender !== 'system').length,
          phoneAlreadyShared: false,
          actorName: selectedWorker?.displayName || 'Muhammad Tariq',
          actorRole: 'worker',
        }),
      });

      setDemoChatMessages((prev) => [
        ...prev,
        {
          id: `msg_${Date.now()}`,
          sender: 'worker',
          text: scan.cleanText || trimmed,
          masked: scan.masked,
          warning: scan.masked || scan.flagged ? (language === 'ur' ? scan.warningUr : scan.warningEn) : undefined,
        },
      ]);
      setDemoChatInput('');
    } catch (err) {
      setMktBanner({
        tone: 'red',
        text: err instanceof Error ? err.message : 'Message scan failed',
      });
    } finally {
      setMktBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-5 pt-2 pb-24 space-y-5 animate-card-in">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2.5">
          <AppBrandIcon size="sm" />
          <span className="type-heading text-[#292D3A]">
            {language === 'ur' ? 'ای مزدور سینٹر — ڈیمو موڈ' : 'E Mazdoor Center — Demo'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] px-3 rounded-full bg-white text-[#292D3A] border border-[#292D3A]/15 type-caption font-medium inline-flex items-center gap-1.5"
        >
          <X className="w-4 h-4" strokeWidth={2} />
          <span>{language === 'ur' ? 'بند کریں' : 'Close'}</span>
        </button>
      </div>

      {/* Demo Mode Tab Switcher */}
      <div className="bg-white rounded-[20px] p-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setDemoTab('negotiation')}
          className={`min-h-[52px] px-4 rounded-[14px] type-caption font-medium inline-flex items-center justify-center gap-2 transition-colors ${
            demoTab === 'negotiation'
              ? 'bg-[#3B1EFF] text-white'
              : 'bg-transparent text-[#292D3A]/75 hover:bg-[#D7E8FA]/40'
          }`}
        >
          <Play className="w-4 h-4" strokeWidth={2} />
          <span>{language === 'ur' ? 'مذاکرات ڈیمو' : 'Negotiation Demo'}</span>
        </button>
        <button
          type="button"
          onClick={() => setDemoTab('marketplace')}
          className={`min-h-[52px] px-4 rounded-[14px] type-caption font-medium inline-flex items-center justify-center gap-2 transition-colors ${
            demoTab === 'marketplace'
              ? 'bg-[#3B1EFF] text-white'
              : 'bg-transparent text-[#292D3A]/75 hover:bg-[#D7E8FA]/40'
          }`}
        >
          <Compass className="w-4 h-4" strokeWidth={2} />
          <span>{language === 'ur' ? 'لائیو مارکیٹ پلیس ڈیمو' : 'Live Marketplace Demo'}</span>
        </button>
      </div>

      {/* ================= TAB 2: LIVE MARKETPLACE DEMO ================= */}
      {demoTab === 'marketplace' && (
        <div className="space-y-5 animate-card-in">
          <div className="bg-white rounded-[20px] p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="type-heading text-[#292D3A]">
                {language === 'ur'
                  ? 'لائیو مارکیٹ پلیس ڈیمو (ٹھیکیدار بمقابلہ مزدور)'
                  : 'Live Marketplace Demo (Contractor ↔ Worker)'}
              </h2>
              <p className="type-caption text-[#292D3A]/65">
                {language === 'ur'
                  ? 'فوری اشتہار شائع کریں، اسکیم فلٹر اور فون ماسکنگ آزمائیں، اور درخواست سے براہِ راست مذاکرات شروع کریں۔'
                  : 'Publish an urgent listing, test scam & phone masking via Trust Agent, apply as a worker, and launch Negotiation.'}
              </p>
            </div>

            {mktBanner && (
              <div
                className={`p-4 rounded-[16px] type-caption font-medium flex items-start gap-2.5 ${
                  mktBanner.tone === 'red'
                    ? 'bg-[#E5484D]/10 text-[#E5484D]'
                    : mktBanner.tone === 'mint'
                      ? 'bg-[#5DF9C0]/30 text-[#292D3A]'
                      : 'bg-[#D7E8FA]/55 text-[#292D3A]'
                }`}
              >
                {mktBanner.tone === 'red' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} />
                ) : (
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-[#3B1EFF]" strokeWidth={2} />
                )}
                <span>{mktBanner.text}</span>
              </div>
            )}

            {/* TOP PANEL: CONTRACTOR SIDE */}
            <div className="rounded-[20px] border border-[#292D3A]/10 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-3.5 py-1.5 rounded-full bg-[#3B1EFF] text-white type-caption font-medium inline-flex items-center gap-2">
                  <Building2 className="w-4 h-4" strokeWidth={2} />
                  <span>{language === 'ur' ? 'ٹھیکیدار پینل' : 'Contractor Side'}</span>
                </span>
                {mktBusy && <Soundbars mode="thinking" tone="ocean" size="sm" />}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={mktBusy}
                  onClick={() => void handlePublishDemoListing('urgent')}
                  className="min-h-[54px] px-4 rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-caption font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <Zap className="w-4 h-4" strokeWidth={2} />
                  <span>
                    {language === 'ur' ? 'فوری اشتہار شائع کریں (لاہور)' : 'Publish Urgent Listing (Lahore)'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={mktBusy}
                  onClick={() => void handlePublishDemoListing('scam_test')}
                  className="min-h-[54px] px-4 rounded-[16px] bg-[#292D3A] text-white type-caption font-medium inline-flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <ShieldCheck className="w-4 h-4" strokeWidth={2} />
                  <span>
                    {language === 'ur' ? 'اسکیم اشتہار فلٹر آزمائیں' : 'Test Scam Listing Filter'}
                  </span>
                </button>
              </div>

              {/* Incoming Applicants */}
              {demoApplicants.length > 0 && (
                <div className="pt-3 border-t border-[#292D3A]/10 space-y-2.5">
                  <div className="type-caption font-medium text-[#292D3A]">
                    {language === 'ur'
                      ? `موصولہ امیدوار (${demoApplicants.length})`
                      : `Incoming Applicants (${demoApplicants.length})`}
                  </div>
                  {demoApplicants.map((app) => (
                    <div
                      key={app.id}
                      className="p-3.5 rounded-[16px] bg-[#D7E8FA]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <AvatarInitials name={app.workerName} size="sm" />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="type-body font-medium text-[#292D3A]">{app.workerName}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[#3B1EFF] text-white text-xs font-medium tabular-nums">
                              {app.matchScore}% match
                            </span>
                          </div>
                          <p className="type-caption text-[#292D3A]/75">
                            {language === 'ur' ? app.reasonUr : app.reasonEn}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedWorkerId(app.workerId);
                          setOfferedWage(3400);
                          setContractorMaxBudget(3900);
                          setDemoTab('negotiation');
                          void startDemoSession(app.workerId, 3400, 3900);
                        }}
                        className="min-h-[48px] px-4 rounded-[14px] bg-[#3B1EFF] text-white type-caption font-medium shrink-0 active:scale-[0.98]"
                      >
                        {language === 'ur' ? 'آفر بھیجیں → مذاکرات' : 'Send Offer → Negotiate'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* BOTTOM PANEL: WORKER LIVE EXPLORE SIDE */}
            <div className="rounded-[20px] border border-[#292D3A]/10 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-3.5 py-1.5 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium inline-flex items-center gap-2">
                  <HardHat className="w-4 h-4" strokeWidth={2} />
                  <span>{language === 'ur' ? 'مزدور لائیو Explore فیڈ' : 'Worker Live Explore Feed'}</span>
                </span>
                {pendingNewListings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSeededListings((prev) => [...pendingNewListings, ...prev]);
                      setPendingNewListings([]);
                      triggerHaptic([14]);
                    }}
                    className="min-h-[40px] px-4 rounded-full bg-[#3B1EFF] text-white type-caption font-medium inline-flex items-center gap-1.5 animate-card-in"
                  >
                    <Zap className="w-3.5 h-3.5" strokeWidth={2.2} />
                    <span>
                      {language === 'ur'
                        ? `${pendingNewListings.length} نیا کام — لوڈ کریں`
                        : `${pendingNewListings.length} new job — tap to load`}
                    </span>
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {seededListings.slice(0, 4).map((job) => {
                  const applied = demoApplicants.some((a) => a.jobId === job.id);
                  return (
                    <div
                      key={job.id}
                      className="p-4 rounded-[16px] bg-[#D7E8FA]/35 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusChip
                              status={job.urgency === 'urgent' ? 'urgent' : 'standard'}
                              language={language}
                            />
                            {job.contractorVerified && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#3B1EFF]">
                                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={2} />
                                {language === 'ur' ? 'تصدیق شدہ' : 'Verified'}
                              </span>
                            )}
                          </div>
                          <h3 className="type-body font-medium text-[#292D3A]">
                            {job.title || `${job.skill} — ${getLocalizedCityName(job.city, language, job.province)}`}
                          </h3>
                          <div className="type-heading text-[#3B1EFF] tabular-nums">
                            {formatWageRange(job, language)}
                          </div>
                          <div className="type-caption text-[#292D3A]/65">
                            {job.localityHint ? `${job.localityHint}, ` : ''}
                            {getLocalizedCityName(job.city, language, job.province)} · {job.contractorName}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleWorkerApplyDemo(job)}
                          className={`min-h-[48px] px-4 rounded-[14px] type-caption font-medium shrink-0 active:scale-[0.98] ${
                            applied
                              ? 'bg-[#5DF9C0] text-[#292D3A]'
                              : 'bg-[#3B1EFF] text-white'
                          }`}
                        >
                          {applied
                            ? language === 'ur'
                              ? 'چیٹ کھولیں'
                              : 'Open Chat'
                            : language === 'ur'
                              ? 'دلچسپی ہے'
                              : 'Interested'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Inline Demo Chat with live Privacy Masking test */}
              {activeChatJob && (
                <div className="p-4 rounded-[18px] bg-[#292D3A] text-white space-y-3 animate-card-in">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <MessageSquare className="w-4 h-4 text-[#5DF9C0] shrink-0" strokeWidth={2} />
                      <span className="type-caption font-medium truncate">
                        {activeChatJob.title || getLocalizedCityName(activeChatJob.city, language, activeChatJob.province)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveChatJob(null)}
                      className="text-white/70 hover:text-white p-1"
                      aria-label="Close demo chat"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-2 max-h-44 overflow-y-auto">
                    {demoChatMessages.map((m) => (
                      <div key={m.id} className="space-y-1">
                        <div
                          className={`px-3.5 py-2.5 rounded-[14px] type-caption ${
                            m.sender === 'system'
                              ? 'bg-white/10 text-white/80 text-center'
                              : 'bg-[#5DF9C0] text-[#292D3A]'
                          }`}
                        >
                          {m.text}
                        </div>
                        {m.warning && (
                          <div className="px-3 py-1.5 rounded-[10px] bg-[#E5484D]/25 text-white type-caption">
                            {m.warning}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={mktBusy}
                      onClick={() => void handleSendDemoChatMessage('Mera number 0300-1234567 par call karein')}
                      className="min-h-[40px] px-3 rounded-full bg-white/15 text-white text-xs font-medium active:scale-[0.98]"
                    >
                      {language === 'ur'
                        ? 'فون ماسکنگ آزمائیں (0300-1234567)'
                        : 'Test Phone Masking (0300-1234567)'}
                    </button>
                    <button
                      type="button"
                      disabled={mktBusy}
                      onClick={() => void handleSendDemoChatMessage('Kitni mazdoori hai?')}
                      className="min-h-[40px] px-3 rounded-full bg-white/15 text-white text-xs font-medium active:scale-[0.98]"
                    >
                      Kitni mazdoori hai?
                    </button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSendDemoChatMessage(demoChatInput);
                    }}
                  >
                    <VoiceInput
                      variant="dark"
                      value={demoChatInput}
                      onChange={setDemoChatInput}
                      language={language}
                      placeholder={language === 'ur' ? 'پیغام بولیں یا لکھیں...' : 'Speak or type a demo message...'}
                      trailingAction={
                        <button
                          type="submit"
                          disabled={mktBusy || !demoChatInput.trim()}
                          className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[#5DF9C0] text-[#292D3A] flex items-center justify-center disabled:opacity-45"
                        >
                          <Send className="w-4 h-4" strokeWidth={2} />
                        </button>
                      }
                    />
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 1: SPLIT-SCREEN NEGOTIATION DEMO ================= */}
      {demoTab === 'negotiation' && (
      <div className="bg-white rounded-[20px] p-5 space-y-4">
        <div className="space-y-1">
          <h2 className="type-heading text-[#292D3A]">
            {language === 'ur' ? 'ڈیمو موڈ: دونوں طرف لائیو مذاکرات' : 'Demo Mode: Split-Screen Negotiation'}
          </h2>
          <p className="type-caption text-[#292D3A]/65">
            {language === 'ur'
              ? 'دونوں فریق کی خفیہ حد سرور پر محفوظ رہتی ہے — کبھی دوسری طرف ظاہر نہیں ہوتی۔'
              : 'Real Negotiation Agent with server-private limits for both sides.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSelectedWorkerId('demo_worker_01');
              setOfferedWage(3300);
              setContractorMaxBudget(3800);
              void startDemoSession('demo_worker_01', 3300, 3800);
            }}
            className="min-h-[56px] px-4 rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-caption font-medium flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            <Play className="w-4 h-4" strokeWidth={2} />
            <span>{language === 'ur' ? 'مثال 1: اتفاق ممکن (ڈیل پکی)' : 'Preset A: Overlap → Deal'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSelectedWorkerId('demo_worker_03');
              setOfferedWage(2700);
              setContractorMaxBudget(3000);
              void startDemoSession('demo_worker_03', 2700, 3000);
            }}
            className="min-h-[56px] px-4 rounded-[16px] bg-[#292D3A] text-white type-caption font-medium flex items-center justify-center gap-2 active:scale-[0.98]"
          >
            <RefreshCw className="w-4 h-4" strokeWidth={2} />
            <span>{language === 'ur' ? 'مثال 2: 3 راؤنڈز (نو ڈیل)' : 'Preset B: 3-Round No Deal'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pt-3 border-t border-[#292D3A]/10">
          <div className="space-y-1">
            <label className="type-caption text-[#292D3A]/65 block">
              {language === 'ur' ? 'مزدور' : 'Worker'}
            </label>
            <select
              value={selectedWorkerId}
              onChange={(e) => setSelectedWorkerId(e.target.value)}
              className="w-full min-h-[52px] px-3 rounded-[14px] bg-[#D7E8FA]/45 text-[#292D3A] type-caption focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
            >
              {workers.map((w) => (
                <option key={w.uid} value={w.uid}>
                  {w.displayName} ({getLocalizedCityName(w.city, language, w.province)})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="type-caption text-[#292D3A]/65 block">
              {language === 'ur' ? 'ابتدائی آفر' : 'Opening'}
            </label>
            <input
              type="number"
              value={offeredWage}
              onChange={(e) => setOfferedWage(Number(e.target.value))}
              className="w-full min-h-[52px] px-3 rounded-[14px] bg-[#D7E8FA]/45 text-[#292D3A] type-caption tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
            />
          </div>
          <div className="space-y-1">
            <label className="type-caption text-[#292D3A]/65 block">
              {language === 'ur' ? 'خفیہ حد' : 'Private Max'}
            </label>
            <input
              type="number"
              value={contractorMaxBudget}
              onChange={(e) => setContractorMaxBudget(Number(e.target.value))}
              className="w-full min-h-[52px] px-3 rounded-[14px] bg-[#D7E8FA]/45 text-[#292D3A] type-caption tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B1EFF]"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void startDemoSession()}
            className="min-h-[52px] px-4 rounded-[14px] bg-[#3B1EFF] text-white type-caption font-medium active:scale-[0.98]"
          >
            {language === 'ur' ? 'شروع کریں' : 'Start'}
          </button>
        </div>
      </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-[16px] bg-[#E5484D]/10 text-[#E5484D] type-caption font-medium">
          {error}
        </div>
      )}

      {/* STACKED SPLIT VIEW: CONTRACTOR ON TOP (OCEAN BLUE), WORKER (SIMULATED) BELOW (MINT) */}
      {demoTab === 'negotiation' && negotiation && (
        <div className="bg-white rounded-[28px] shadow-sheet overflow-hidden animate-card-in">
          {/* Shared Current Offer Header */}
          <div className="bg-[#292D3A] text-white px-5 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <StatusChip status={negotiation.status} language={language} onDark />
              <span className="type-caption text-white/65 tabular-nums">
                {language === 'ur' ? `راؤنڈ ${negotiation.roundCount}/3` : `Round ${negotiation.roundCount}/3`}
              </span>
            </div>
            <div className="type-heading text-[#5DF9C0] tabular-nums">
              {formatWage(negotiation.currentOffer, language)}
            </div>
          </div>

          {/* TOP PANEL: CONTRACTOR (Ocean Blue label) */}
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="px-3.5 py-1.5 rounded-full bg-[#3B1EFF] text-white type-caption font-medium inline-flex items-center gap-2">
                <Building2 className="w-4 h-4" strokeWidth={2} />
                <span>{language === 'ur' ? 'ٹھیکیدار (Contractor)' : 'Contractor'}</span>
              </span>
              <div className="flex items-center gap-2">
                <Soundbars mode={busy ? 'thinking' : 'idle'} tone="ocean" size="sm" />
                <span className="type-caption text-[#292D3A]/65">
                  {negotiation.contractorAccepted ? (language === 'ur' ? 'منظور' : 'Accepted') : (language === 'ur' ? 'جاری' : 'Active')}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-[16px] bg-[#D7E8FA]/45 type-body text-[#292D3A]">
              {contractorPrompt}
            </div>

            {negotiation.status === 'active' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendSideTurn('contractor', 'Haan, done hai', 'accept')}
                    className="min-h-[56px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98]"
                  >
                    <CheckCircle2 className="w-5 h-5" strokeWidth={2} />
                    <span>{language === 'ur' ? 'ہاں، ڈن' : 'Accept'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendSideTurn('contractor', 'Nahi, cancel', 'reject')}
                    className="min-h-[56px] rounded-[16px] bg-white border border-[#E5484D]/40 text-[#E5484D] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98]"
                  >
                    <XCircle className="w-5 h-5" strokeWidth={2} />
                    <span>{language === 'ur' ? 'نہیں' : 'Decline'}</span>
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!contractorInput.trim()) return;
                    const txt = contractorInput.trim();
                    setContractorInput('');
                    void sendSideTurn('contractor', txt);
                  }}
                >
                  <VoiceInput
                    value={contractorInput}
                    onChange={setContractorInput}
                    language={language}
                    placeholder={language === 'ur' ? 'نیا ریٹ بولیں یا لکھیں (مثلاً 3500 روپے)...' : 'Speak or type counter (e.g. "3500 rupay")...'}
                    trailingAction={
                      <button
                        type="submit"
                        disabled={busy || !contractorInput.trim()}
                        aria-label="Send contractor reply"
                        className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[#3B1EFF] text-white flex items-center justify-center disabled:opacity-45"
                      >
                        <Send className="w-5 h-5" strokeWidth={2} />
                      </button>
                    }
                  />
                </form>
              </div>
            )}
          </div>

          {/* CLEAR DIVIDER BETWEEN STACKED PANELS */}
          <div className="border-t-2 border-[#292D3A]/10" />

          {/* BOTTOM PANEL: WORKER (SIMULATED) (Mint label) */}
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="px-3.5 py-1.5 rounded-full bg-[#5DF9C0] text-[#292D3A] type-caption font-medium inline-flex items-center gap-2">
                <HardHat className="w-4 h-4" strokeWidth={2} />
                <span>
                  {language === 'ur'
                    ? `مزدور (ڈیمو: ${negotiation.workerName})`
                    : `Worker (simulated: ${negotiation.workerName})`}
                </span>
              </span>
              <div className="flex items-center gap-2">
                <Soundbars mode={busy ? 'thinking' : 'idle'} tone="charcoal" size="sm" />
                <span className="type-caption text-[#292D3A]/65">
                  {negotiation.workerAccepted ? (language === 'ur' ? 'منظور' : 'Accepted') : (language === 'ur' ? 'خفیہ حد فعال' : 'Private min')}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-[16px] bg-[#D7E8FA]/45 type-body text-[#292D3A]">
              {workerPrompt}
            </div>

            {negotiation.status === 'active' && (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void triggerSimulatedWorker()}
                  className="w-full min-h-[56px] rounded-[16px] bg-[#5DF9C0] text-[#292D3A] type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  {busy ? (
                    <Soundbars mode="loading" tone="charcoal" size="sm" />
                  ) : (
                    <Play className="w-5 h-5" strokeWidth={2} />
                  )}
                  <span>
                    {language === 'ur' ? 'مزدور کا خودکار جواب چلائیں' : 'Auto-Reply as Simulated Worker'}
                  </span>
                </button>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!workerInput.trim()) return;
                    const txt = workerInput.trim();
                    setWorkerInput('');
                    void sendSideTurn('worker', txt);
                  }}
                >
                  <VoiceInput
                    value={workerInput}
                    onChange={setWorkerInput}
                    language={language}
                    placeholder={language === 'ur' ? 'یا خود مزدور بن کر بولیں یا لکھیں...' : 'Or speak / type reply as worker...'}
                    trailingAction={
                      <button
                        type="submit"
                        disabled={busy || !workerInput.trim()}
                        aria-label="Send worker reply"
                        className="min-h-[44px] min-w-[44px] rounded-[12px] bg-[#292D3A] text-white flex items-center justify-center disabled:opacity-45"
                      >
                        <Send className="w-5 h-5" strokeWidth={2} />
                      </button>
                    }
                  />
                </form>
              </div>
            )}
          </div>

          {/* Shuttle Transcript */}
          <div className="border-t border-[#292D3A]/10 px-5 py-4 space-y-2 bg-[#D7E8FA]/25">
            <h3 className="type-caption font-medium text-[#292D3A]">
              {language === 'ur' ? 'مذاکرات کا ریکارڈ' : 'Shuttle Transcript'}
            </h3>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {negotiation.rounds.map((r, i) => (
                <div key={i} className="p-3 rounded-[14px] bg-white type-caption">
                  <span className="font-medium text-[#3B1EFF] tabular-nums me-2">
                    R{r.roundNumber} · {r.speaker} · {formatWage(r.proposedWage, language)}
                  </span>
                  <span className="text-[#292D3A]/75">{language === 'ur' ? r.messageUr : r.messageEn}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Floating "Exit demo" Pill */}
      <button
        type="button"
        onClick={onClose}
        className="fixed bottom-5 end-5 z-40 min-h-[52px] px-5 rounded-full bg-[#292D3A] text-white type-caption font-medium shadow-sheet inline-flex items-center gap-2 active:scale-[0.98] transition-transform"
      >
        <X className="w-4 h-4" strokeWidth={2} />
        <span>{language === 'ur' ? 'ڈیمو بند کریں' : 'Exit demo'}</span>
      </button>
    </div>
  );
};
