import { Type } from '@google/genai';
import { getGeminiClient, TEXT_MODEL, withRetry } from '../geminiClient.ts';
import type { DisputeStatement, SentimentLabel } from '../../shared/types.ts';
import { sanitizeAndMaskText } from '../../shared/marketplace.ts';
import { addAgentLog, recordTrustSignal } from '../store.ts';

export interface RateDealInput {
  dealId: string;
  targetUid: string;
  targetName: string;
  targetRole: 'worker' | 'contractor';
  stars: number;
  comment: string;
  wasNoShow?: boolean;
  previousAvgRating: number;
  previousRatingCount: number;
  previousJobsCompleted: number;
  previousNoShows: number;
  actorUid: string;
}

export interface RateDealOutput {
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
}

const ABUSIVE_KEYWORDS = [
  'chor', 'harami', 'kamina', 'gali', 'fraud', 'dhoka', 'scam', 'idiot', 'stupid', 'thief', 'چور', 'دھوکہ', 'بدمعاش',
];

export async function runTrustRatingAgent(input: RateDealInput): Promise<RateDealOutput> {
  const safeStars = Math.max(1, Math.min(5, Math.round(input.stars)));
  const safeComment = (input.comment || '').trim().slice(0, 500);

  let sentiment: SentimentLabel = safeStars >= 4 ? 'positive' : safeStars === 3 ? 'neutral' : 'negative';
  let flaggedLanguage = ABUSIVE_KEYWORDS.some((kw) => safeComment.toLowerCase().includes(kw));

  if (safeComment.length > 0) {
    try {
      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: `Classify this post-job review comment (Urdu, Roman Urdu, or English) from a daily-wage marketplace.
Rating: ${safeStars}/5. Comment: "${safeComment}"`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sentiment: {
                  type: Type.STRING,
                  enum: ['positive', 'neutral', 'negative', 'abusive'],
                },
                flaggedLanguage: {
                  type: Type.BOOLEAN,
                  description: 'True if the comment contains abusive language, slurs, threats, or severe harassment.',
                },
              },
              required: ['sentiment', 'flaggedLanguage'],
            },
          },
        })
      );
      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        sentiment?: SentimentLabel;
        flaggedLanguage?: boolean;
      };
      if (parsed.sentiment && ['positive', 'neutral', 'negative', 'abusive'].includes(parsed.sentiment)) {
        sentiment = parsed.sentiment;
      }
      if (typeof parsed.flaggedLanguage === 'boolean') {
        flaggedLanguage = flaggedLanguage || parsed.flaggedLanguage;
      }
      if (flaggedLanguage) {
        sentiment = 'abusive';
      }
    } catch (err) {
      console.error('TrustAgent sentiment classification error:', err instanceof Error ? err.message : err);
    }
  }

  // Rolling statistics computation
  const ratingCount = Math.max(0, input.previousRatingCount) + 1;
  const totalStars = input.previousAvgRating * Math.max(0, input.previousRatingCount) + safeStars;
  const avgRating = Math.round((totalStars / ratingCount) * 100) / 100;

  const noShows = Math.max(0, input.previousNoShows) + (input.wasNoShow ? 1 : 0);
  const jobsCompleted = Math.max(0, input.previousJobsCompleted) + (input.wasNoShow ? 0 : 1);
  const totalAttempts = Math.max(1, jobsCompleted + noShows);
  const completionRate = Math.round((jobsCompleted / totalAttempts) * 100);

  // Record trust signals and check auto-flagging rules
  const flagRec = recordTrustSignal({
    uid: input.targetUid,
    name: input.targetName,
    role: input.targetRole,
    lowRating: safeStars <= 2,
    noShow: Boolean(input.wasNoShow),
    abusive: flaggedLanguage,
  });

  addAgentLog({
    agentName: 'TrustAgent',
    action: flagRec.flagged ? 'rate_and_flag_user' : 'rate_deal',
    inputSummary: `Rated ${input.targetName} ${safeStars}★ (${sentiment}) for deal ${input.dealId}`,
    outputSummary: flagRec.flagged
      ? `Updated rating=${avgRating}★; FLAGGED user for review (${flagRec.reason})`
      : `Updated rating=${avgRating}★, completion=${completionRate}%`,
    relatedId: input.dealId,
    actorUid: input.actorUid,
  });

  return {
    stars: safeStars,
    sentiment,
    flaggedLanguage,
    newStats: {
      avgRating,
      ratingCount,
      jobsCompleted,
      completionRate,
      noShows,
    },
    userFlagged: flagRec.flagged,
    flagReason: flagRec.reason,
    replyUr: flagRec.flagged
      ? 'آپ کی رائے محفوظ ہو گئی ہے۔ حفاظتی جائزے کے لیے اس اکاؤنٹ کو فلیگ کر دیا گیا ہے۔'
      : 'شکریہ! آپ کی ریٹنگ محفوظ ہو گئی ہے۔',
    replyEn: flagRec.flagged
      ? 'Your rating was saved. This account has been flagged for admin review.'
      : 'Thank you! Your rating has been saved.',
  };
}

export interface MediateDisputeInput {
  dealId: string;
  workerId: string;
  workerName: string;
  contractorId: string;
  contractorName: string;
  finalWage: number;
  statements: DisputeStatement[];
  againstUid: string;
  againstName: string;
  againstRole: 'worker' | 'contractor';
  actorUid: string;
}

export interface MediateDisputeOutput {
  summaryUr: string;
  summaryEn: string;
  resolutionUr: string;
  resolutionEn: string;
  advisoryNote: string;
  status: 'awaiting_other_party' | 'resolved' | 'escalated';
  userFlagged: boolean;
  flagReason: string;
}

export async function runDisputeMediationAgent(input: MediateDisputeInput): Promise<MediateDisputeOutput> {
  const hasWorkerStatement = input.statements.some((s) => s.byRole === 'worker');
  const hasContractorStatement = input.statements.some((s) => s.byRole === 'contractor');

  const flagRec = recordTrustSignal({
    uid: input.againstUid,
    name: input.againstName,
    role: input.againstRole,
    dispute: true,
  });

  let summaryUr = 'فریقین کا مؤقف ریکارڈ کر لیا گیا ہے۔';
  let summaryEn = 'Dispute statements have been recorded.';
  let resolutionUr =
    'مشاورتی تجویز: کام کے وقت اور مکمل شدہ حصے کے مطابق باہمی رضامندی سے جزوی یا مکمل ادائیگی طے کی جائے۔';
  let resolutionEn =
    'Advisory proposal: Settle fairly based on completed hours/work (e.g., partial payment or neutral re-rating).';

  try {
    const ai = getGeminiClient();
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: `Mediate a daily-wage marketplace dispute neutrally.
Deal agreed wage: Rs ${input.finalWage}/day.
Worker: ${input.workerName}, Contractor: ${input.contractorName}.
Statements: ${JSON.stringify(input.statements)}
Provide a neutral summary and a polite, fair ADVISORY resolution (e.g., partial payment, re-rating, or mediation follow-up) in both Urdu and English. Never take sides or invent facts.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summaryUr: { type: Type.STRING },
              summaryEn: { type: Type.STRING },
              resolutionUr: { type: Type.STRING },
              resolutionEn: { type: Type.STRING },
              escalate: { type: Type.BOOLEAN },
            },
            required: ['summaryUr', 'summaryEn', 'resolutionUr', 'resolutionEn', 'escalate'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      summaryUr?: string;
      summaryEn?: string;
      resolutionUr?: string;
      resolutionEn?: string;
      escalate?: boolean;
    };
    if (parsed.summaryUr) summaryUr = parsed.summaryUr.slice(0, 480);
    if (parsed.summaryEn) summaryEn = parsed.summaryEn.slice(0, 480);
    if (parsed.resolutionUr) resolutionUr = parsed.resolutionUr.slice(0, 480);
    if (parsed.resolutionEn) resolutionEn = parsed.resolutionEn.slice(0, 480);

    const status: 'awaiting_other_party' | 'resolved' | 'escalated' =
      parsed.escalate || flagRec.flagged
        ? 'escalated'
        : hasWorkerStatement && hasContractorStatement
          ? 'resolved'
          : 'awaiting_other_party';

    addAgentLog({
      agentName: 'TrustAgent',
      action: 'mediate_dispute',
      inputSummary: `Dispute on deal ${input.dealId} (${input.statements.length} statement(s))`,
      outputSummary: `Advisory status=${status}; flagged=${flagRec.flagged}. ${summaryEn.slice(0, 140)}`,
      relatedId: input.dealId,
      actorUid: input.actorUid,
    });

    return {
      summaryUr,
      summaryEn,
      resolutionUr,
      resolutionEn,
      advisoryNote: 'Advisory only — logged for transparency and admin review.',
      status,
      userFlagged: flagRec.flagged,
      flagReason: flagRec.reason,
    };
  } catch (err) {
    console.error('Dispute mediation error:', err instanceof Error ? err.message : err);
    const status = hasWorkerStatement && hasContractorStatement ? 'resolved' : 'awaiting_other_party';
    addAgentLog({
      agentName: 'TrustAgent',
      action: 'mediate_dispute_fallback',
      inputSummary: `Dispute on deal ${input.dealId}`,
      outputSummary: `Recorded statements; advisory status=${status}`,
      relatedId: input.dealId,
      actorUid: input.actorUid,
    });
    return {
      summaryUr,
      summaryEn,
      resolutionUr,
      resolutionEn,
      advisoryNote: 'Advisory only — logged for transparency and admin review.',
      status,
      userFlagged: flagRec.flagged,
      flagReason: flagRec.reason,
    };
  }
}

export interface ScanListingInput {
  jobId: string;
  title: string;
  description: string;
  wageMin: number;
  wageMax: number;
  wageType: 'daily' | 'hourly' | 'fixed';
  actorUid: string;
  actorName: string;
}

export interface ScanListingOutput {
  cleanTitle: string;
  cleanDescription: string;
  riskFlag: 'none' | 'low' | 'medium' | 'high';
  riskReason: string;
  shouldHide: boolean;
  maskedContact: boolean;
  warningUr?: string;
  warningEn?: string;
}

export async function runListingTrustScan(input: ScanListingInput): Promise<ScanListingOutput> {
  const titleCheck = sanitizeAndMaskText(input.title || '', true);
  const descCheck = sanitizeAndMaskText(input.description || '', true);

  let riskFlag: 'none' | 'low' | 'medium' | 'high' = 'none';
  const reasons: string[] = [];

  if (titleCheck.hasScamSignal || descCheck.hasScamSignal) {
    riskFlag = 'high';
    reasons.push('Possible advance fee / scam wording detected');
  }
  if (titleCheck.hasAbusiveSignal || descCheck.hasAbusiveSignal) {
    riskFlag = 'high';
    reasons.push('Abusive language detected in listing');
  }
  if (titleCheck.masked || descCheck.masked) {
    if (riskFlag === 'none') riskFlag = 'low';
    reasons.push('Off-platform phone/link masked');
  }
  if (input.wageType === 'daily' && input.wageMax > 40000) {
    if (riskFlag === 'none') riskFlag = 'medium';
    reasons.push('Unusually high daily wage');
  }

  // Optional Gemini verification for nuanced scam detection when text is substantial
  if (descCheck.cleaned.length > 25 && riskFlag !== 'high') {
    try {
      const ai = getGeminiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: `Inspect this Pakistan daily-wage job listing for fraud/scam signals (asking workers for registration fee, advance deposit, CNIC photos upfront, fake overseas visa promises, or severe abuse).
Title: "${titleCheck.cleaned}"
Description: "${descCheck.cleaned}"
Wage: PKR ${input.wageMin}-${input.wageMax} (${input.wageType})`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                riskFlag: { type: Type.STRING, enum: ['none', 'low', 'medium', 'high'] },
                reason: { type: Type.STRING },
              },
              required: ['riskFlag', 'reason'],
            },
          },
        })
      );
      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        riskFlag?: 'none' | 'low' | 'medium' | 'high';
        reason?: string;
      };
      if (parsed.riskFlag === 'high') {
        riskFlag = 'high';
        if (parsed.reason) reasons.push(parsed.reason.slice(0, 180));
      } else if (parsed.riskFlag === 'medium' && riskFlag === 'none') {
        riskFlag = 'medium';
        if (parsed.reason) reasons.push(parsed.reason.slice(0, 180));
      }
    } catch (err) {
      console.error('TrustAgent listing scan fallback:', err instanceof Error ? err.message : err);
    }
  }

  const shouldHide = riskFlag === 'high';
  if (shouldHide) {
    recordTrustSignal({
      uid: input.actorUid,
      name: input.actorName || 'Contractor',
      role: 'contractor',
      abusive: titleCheck.hasAbusiveSignal || descCheck.hasAbusiveSignal,
      dispute: titleCheck.hasScamSignal || descCheck.hasScamSignal,
      reasonHint: reasons.join('; '),
    });
  }

  addAgentLog({
    agentName: 'TrustAgent',
    action: shouldHide ? 'flag_listing_high_risk' : 'scan_listing',
    inputSummary: `Scanned listing "${titleCheck.cleaned.slice(0, 60)}"`,
    outputSummary: `risk=${riskFlag}, masked=${titleCheck.masked || descCheck.masked}, hidden=${shouldHide}`,
    relatedId: input.jobId,
    actorUid: input.actorUid,
  });

  const maskedContact = titleCheck.masked || descCheck.masked;
  return {
    cleanTitle: titleCheck.cleaned.slice(0, 140),
    cleanDescription: descCheck.cleaned.slice(0, 1000),
    riskFlag,
    riskReason: reasons.join('; ').slice(0, 280),
    shouldHide,
    maskedContact,
    warningUr: shouldHide
      ? 'یہ اشتہار حفاظتی جائزے کے لیے عارضی طور پر چھپا دیا گیا ہے۔'
      : maskedContact
        ? 'حفاظت کے لیے فون نمبر یا لنک چھپا دیا گیا ہے — پہلے ایپ میں بات کریں۔'
        : undefined,
    warningEn: shouldHide
      ? 'This listing was temporarily hidden for safety review.'
      : maskedContact
        ? 'Phone number or link was masked for safety — Pehle app mein baat karein.'
        : undefined,
  };
}

export interface ScanMessageInput {
  conversationId: string;
  text: string;
  messageIndex: number;
  phoneAlreadyShared: boolean;
  actorUid: string;
  actorName: string;
  actorRole: 'worker' | 'contractor';
}

export interface ScanMessageOutput {
  cleanText: string;
  masked: boolean;
  flagged: boolean;
  blocked: boolean;
  warningUr?: string;
  warningEn?: string;
}

export async function runMessageTrustScan(input: ScanMessageInput): Promise<ScanMessageOutput> {
  const shouldMaskContacts = !input.phoneAlreadyShared && input.messageIndex < 2;
  const check = sanitizeAndMaskText(input.text || '', shouldMaskContacts);

  const flagged = check.hasScamSignal || check.hasAbusiveSignal;
  if (flagged) {
    recordTrustSignal({
      uid: input.actorUid,
      name: input.actorName || 'User',
      role: input.actorRole,
      abusive: check.hasAbusiveSignal,
      dispute: check.hasScamSignal,
      reasonHint: check.hasScamSignal ? 'Scam/advance-payment pattern in chat' : 'Abusive language in chat',
    });
  }

  addAgentLog({
    agentName: 'TrustAgent',
    action: flagged ? 'flag_chat_message' : check.masked ? 'mask_chat_contact' : 'scan_chat_message',
    inputSummary: `Chat ${input.conversationId.slice(0, 18)} msg #${input.messageIndex + 1}`,
    outputSummary: `masked=${check.masked}, flagged=${flagged}`,
    relatedId: input.conversationId,
    actorUid: input.actorUid,
  });

  return {
    cleanText: check.cleaned.slice(0, 500),
    masked: check.masked,
    flagged,
    blocked: check.hasAbusiveSignal,
    warningUr: check.hasAbusiveSignal
      ? 'براہ کرم شائستہ زبان استعمال کریں۔ یہ پیغام روک دیا گیا ہے۔'
      : check.hasScamSignal
        ? 'خبردار: کام سے پہلے کوئی فیس یا ایڈوانس ہرگز نہ بھیجیں۔'
        : check.masked
          ? 'پہلے ایپ میں بات کریں — حفاظت کے لیے نمبر/لنک چھپا دیا گیا ہے۔'
          : undefined,
    warningEn: check.hasAbusiveSignal
      ? 'Please keep messages respectful. This message was blocked.'
      : check.hasScamSignal
        ? 'Safety warning: Never pay advance fees or deposits before work.'
        : check.masked
          ? 'Pehle app mein baat karein — contact info is masked in early messages.'
          : undefined,
  };
}

