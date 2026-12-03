import { type FunctionDeclaration, Type } from '@google/genai';
import { getGeminiClient, parseUrduNumber, TEXT_MODEL, withRetry } from '../geminiClient.ts';
import type { DealTerms, NegotiationRound } from '../../shared/types.ts';
import {
  addAgentLog,
  bookSeededWorkerDate,
  findSeededWorkerInternal,
  getNegotiationState,
  getPrivateLimit,
  isOfferAlreadyLocked,
  markOfferLocked,
  notificationAdapter,
  type ServerNegotiationState,
  setNegotiationState,
  setPrivateLimit,
} from '../store.ts';

const MAX_COUNTER_ROUNDS = 3;

const parseNegotiationIntentTool: FunctionDeclaration = {
  name: 'parseNegotiationIntent',
  description: 'Parses a worker or contractor voice/text negotiation reply in Urdu, Roman Urdu, or English.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      intent: {
        type: Type.STRING,
        enum: ['accept', 'reject', 'counter', 'clarify'],
        description: 'accept if user agrees ("haan", "done", "qabool", "manzoor", "theek hai", "yes"); reject if walking away ("nahi karna", "cancel", "chor do", "no deal"); counter if proposing a new wage or terms; clarify otherwise.',
      },
      proposedWage: {
        type: Type.NUMBER,
        description: 'Numeric daily wage in PKR if the user proposed a counter amount (understand Urdu numbers like saarhe teen hazar = 3500).',
      },
      mealIncluded: {
        type: Type.BOOLEAN,
        description: 'True if user asked for or agreed to include lunch/khana/chai; false if excluded.',
      },
      transportIncluded: {
        type: Type.BOOLEAN,
        description: 'True if user asked for or agreed to include kiraya/transport; false if excluded.',
      },
      startTime: {
        type: Type.STRING,
        description: 'Start time if mentioned, e.g. "08:00", "09:00".',
      },
    },
    required: ['intent'],
  },
};

function roundToFifty(n: number): number {
  return Math.round(n / 50) * 50;
}

export interface StartNegotiationInput {
  negotiationId: string;
  offerId: string;
  jobId: string;
  workerId: string;
  workerName: string;
  contractorId: string;
  contractorName: string;
  offeredWage: number;
  startTime: string;
  date: string;
  contractorMaxBudget?: number; // Private! Stored server-side ONLY.
  workerMinWage?: number;       // Private! Stored server-side ONLY.
  actorUid: string;
}

export interface NegotiationStepInput {
  negotiationId: string;
  role: 'worker' | 'contractor';
  utterance: string;
  directAction?: 'accept' | 'reject' | 'counter';
  directWage?: number;
  termsPatch?: Partial<DealTerms>;
  workerMinWage?: number;       // Optional late binding from worker session
  contractorMaxBudget?: number; // Optional late binding from contractor session
  jobDate?: string;
  actorUid: string;
}

export interface NegotiationResponse {
  negotiation: ServerNegotiationState;
  agentPromptToWorkerUr: string;
  agentPromptToWorkerEn: string;
  agentPromptToContractorUr: string;
  agentPromptToContractorEn: string;
  dealLocked: boolean;
  noDeal: boolean;
  finalWage?: number;
  recommendNextWorker?: boolean;
  notificationsDispatched?: Array<{ toUid: string; messageUr: string; messageEn: string; channel: string }>;
}

/**
 * Starts (or resumes) a shuttle negotiation session.
 * Private limits are stored ONLY in server/store.ts and NEVER included in returned JSON.
 */
export async function startNegotiation(input: StartNegotiationInput): Promise<NegotiationResponse> {
  const existing = getNegotiationState(input.negotiationId);
  const existingLimit = getPrivateLimit(input.negotiationId);

  // Resolve seeded worker's private minimum wage strictly on the server if this is a demo worker
  const seeded = findSeededWorkerInternal(input.workerId);
  const resolvedWorkerMin =
    typeof input.workerMinWage === 'number' && input.workerMinWage >= 500
      ? Math.round(input.workerMinWage)
      : existingLimit?.workerMinWage ?? seeded?.privateWageMin ?? Math.max(800, Math.round(input.offeredWage * 0.9));

  const resolvedContractorMax =
    typeof input.contractorMaxBudget === 'number' && input.contractorMaxBudget >= 500
      ? Math.round(input.contractorMaxBudget)
      : existingLimit?.contractorMaxBudget ?? Math.max(input.offeredWage, Math.round(input.offeredWage * 1.1));

  setPrivateLimit({
    negotiationId: input.negotiationId,
    offerId: input.offerId,
    jobId: input.jobId,
    workerId: input.workerId,
    contractorId: input.contractorId,
    contractorMaxBudget: Math.min(30000, Math.max(800, resolvedContractorMax)),
    workerMinWage: Math.min(25000, Math.max(800, resolvedWorkerMin)),
    updatedAt: new Date().toISOString(),
  });

  if (existing && existing.status === 'active') {
    const promptUr = `موجودہ پیشکش ${existing.currentOffer} روپے روزانہ ہے۔ کیا آپ کو منظور ہے؟ ہاں، ڈن یا اپنا ریٹ بتائیں۔`;
    const promptEn = `Current offer is Rs ${existing.currentOffer}/day. Say "Haan, done" to accept or propose your rate.`;
    return {
      negotiation: existing,
      agentPromptToWorkerUr: promptUr,
      agentPromptToWorkerEn: promptEn,
      agentPromptToContractorUr: promptUr,
      agentPromptToContractorEn: promptEn,
      dealLocked: false,
      noDeal: false,
    };
  }

  const limit = getPrivateLimit(input.negotiationId)!;
  const hasOverlap = limit.workerMinWage <= limit.contractorMaxBudget;

  // Fair opening proposal: midpoint inside overlap, OR contractor's initial offeredWage capped by maxBudget
  const openingOffer = hasOverlap
    ? roundToFifty(
        Math.max(
          limit.workerMinWage,
          Math.min(limit.contractorMaxBudget, (limit.workerMinWage + Math.max(input.offeredWage, limit.contractorMaxBudget)) / 2)
        )
      )
    : roundToFifty(Math.min(limit.contractorMaxBudget, Math.max(input.offeredWage, Math.round((input.offeredWage + limit.contractorMaxBudget) / 2))));

  const now = new Date().toISOString();
  const terms: DealTerms = {
    startTime: input.startTime || '08:00',
    mealIncluded: false,
    transportIncluded: false,
  };

  const openingMsgUr = `السلام علیکم! اس کام کے لیے ${openingOffer} روپے روزانہ کی پیشکش ہے، صبح ${terms.startTime} بجے شروع ہوگا۔ کیا ہاں، ڈن کریں یا کوئی اور ریٹ بتانا چاہیں گے؟`;
  const openingMsgEn = `Assalam-o-Alaikum! The proposed daily wage is Rs ${openingOffer}, starting at ${terms.startTime}. Shall we confirm ("Haan, done") or counter?`;

  const state: ServerNegotiationState = {
    id: input.negotiationId,
    offerId: input.offerId,
    jobId: input.jobId,
    workerId: input.workerId,
    workerName: input.workerName,
    contractorId: input.contractorId,
    contractorName: input.contractorName,
    currentOffer: openingOffer,
    roundCount: 1,
    workerAccepted: false,
    contractorAccepted: false,
    terms,
    rounds: [
      {
        roundNumber: 1,
        speaker: 'agent_to_worker',
        proposedWage: openingOffer,
        action: 'propose',
        messageUr: openingMsgUr,
        messageEn: openingMsgEn,
        terms,
        timestamp: now,
      },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };

  setNegotiationState(state);

  addAgentLog({
    agentName: 'NegotiationAgent',
    action: 'start_negotiation',
    inputSummary: `Offer ${input.offerId} between ${input.contractorName} and ${input.workerName} (limits hidden)`,
    outputSummary: `Round 1 opened at Rs ${openingOffer}/day (overlap=${hasOverlap ? 'yes' : 'tight'})`,
    relatedId: input.negotiationId,
    actorUid: input.actorUid,
  });

  return {
    negotiation: state,
    agentPromptToWorkerUr: openingMsgUr,
    agentPromptToWorkerEn: openingMsgEn,
    agentPromptToContractorUr: `ہم نے ${input.workerName} سے ${openingOffer} روپے روزانہ پر بات شروع کی ہے۔ کیا آپ کو یہ ریٹ منظور ہے؟`,
    agentPromptToContractorEn: `We opened negotiation with ${input.workerName} at Rs ${openingOffer}/day. Do you accept this rate?`,
    dealLocked: false,
    noDeal: false,
  };
}

async function parseIntent(utterance: string, directAction?: 'accept' | 'reject' | 'counter', directWage?: number) {
  if (directAction) {
    return {
      intent: directAction,
      proposedWage: directWage,
      mealIncluded: undefined as boolean | undefined,
      transportIncluded: undefined as boolean | undefined,
      startTime: undefined as string | undefined,
    };
  }

  const lower = utterance.trim().toLowerCase();
  const parsedNum = parseUrduNumber(utterance);

  // Fast deterministic check for clear single-word replies before calling Gemini
  if (/^(haan|han|ji|done|ok|yes|qabool|manzoor|theek hai|ہاں|جی|قبول|ٹھیک ہے|منظور)[!.\s]*$/i.test(lower)) {
    return { intent: 'accept' as const, proposedWage: undefined, mealIncluded: undefined, transportIncluded: undefined, startTime: undefined };
  }
  if (/^(nahi|nahin|no|cancel|reject|choro|نہیں|منسوخ)[!.\s]*$/i.test(lower)) {
    return { intent: 'reject' as const, proposedWage: undefined, mealIncluded: undefined, transportIncluded: undefined, startTime: undefined };
  }

  try {
    const ai = getGeminiClient();
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: TEXT_MODEL,
        contents: `User replied during wage negotiation: "${utterance}"`,
        config: {
          systemInstruction:
            'Parse the user reply in Urdu, Roman Urdu, or English into parseNegotiationIntent. Extract numeric wage if mentioned (e.g. "saarhe teen hazar" = 3500) and whether meal (khana/chai) or transport (kiraya) was requested.',
          tools: [{ functionDeclarations: [parseNegotiationIntentTool] }],
        },
      })
    );
    const call = response.functionCalls?.find((fc) => fc.name === 'parseNegotiationIntent');
    const args = (call?.args ?? {}) as Record<string, unknown>;
    const rawIntent = String(args.intent || 'clarify');
    const intent = (['accept', 'reject', 'counter', 'clarify'].includes(rawIntent) ? rawIntent : 'clarify') as
      | 'accept'
      | 'reject'
      | 'counter'
      | 'clarify';
    const wage =
      typeof args.proposedWage === 'number' && Number.isFinite(args.proposedWage)
        ? Math.round(args.proposedWage)
        : parsedNum ?? undefined;

    return {
      intent: wage && intent === 'clarify' ? ('counter' as const) : intent,
      proposedWage: wage,
      mealIncluded: typeof args.mealIncluded === 'boolean' ? args.mealIncluded : undefined,
      transportIncluded: typeof args.transportIncluded === 'boolean' ? args.transportIncluded : undefined,
      startTime: typeof args.startTime === 'string' ? args.startTime : undefined,
    };
  } catch {
    if (parsedNum && parsedNum >= 500) {
      return { intent: 'counter' as const, proposedWage: parsedNum, mealIncluded: undefined, transportIncluded: undefined, startTime: undefined };
    }
    return { intent: 'clarify' as const, proposedWage: undefined, mealIncluded: undefined, transportIncluded: undefined, startTime: undefined };
  }
}

/**
 * Processes one turn from either the worker or the contractor in the shuttle negotiation.
 * Strictly enforces:
 * - Never lock wage < workerMinWage or > contractorMaxBudget
 * - Never reveal one side's private limit to the other
 * - Max 3 counter-offer rounds -> polite "no_deal" recommending next ranked worker
 */
export async function processNegotiationTurn(input: NegotiationStepInput): Promise<NegotiationResponse> {
  const state = getNegotiationState(input.negotiationId);
  const limit = getPrivateLimit(input.negotiationId);

  if (!state || !limit) {
    throw new Error('Negotiation session not found. Please start negotiation first.');
  }

  // Late bind private limits if supplied by the owning role
  if (input.role === 'worker' && typeof input.workerMinWage === 'number' && input.workerMinWage >= 500) {
    limit.workerMinWage = Math.round(input.workerMinWage);
    limit.updatedAt = new Date().toISOString();
    setPrivateLimit(limit);
  }
  if (input.role === 'contractor' && typeof input.contractorMaxBudget === 'number' && input.contractorMaxBudget >= 500) {
    limit.contractorMaxBudget = Math.round(input.contractorMaxBudget);
    limit.updatedAt = new Date().toISOString();
    setPrivateLimit(limit);
  }

  if (state.status !== 'active') {
    return {
      negotiation: state,
      agentPromptToWorkerUr: state.status === 'confirmed' ? `ڈیل پکی ہو چکی ہے: ${state.currentOffer} روپے۔` : 'یہ بات چیت ختم ہو چکی ہے۔',
      agentPromptToWorkerEn: state.status === 'confirmed' ? `Deal is already locked at Rs ${state.currentOffer}.` : 'This negotiation has closed.',
      agentPromptToContractorUr: state.status === 'confirmed' ? `ڈیل پکی ہو چکی ہے: ${state.currentOffer} روپے۔` : 'یہ بات چیت ختم ہو چکی ہے۔',
      agentPromptToContractorEn: state.status === 'confirmed' ? `Deal is already locked at Rs ${state.currentOffer}.` : 'This negotiation has closed.',
      dealLocked: state.status === 'confirmed',
      noDeal: state.status === 'no_deal' || state.status === 'declined',
      finalWage: state.status === 'confirmed' ? state.currentOffer : undefined,
      recommendNextWorker: state.status === 'no_deal' || state.status === 'declined',
    };
  }

  const parsed = await parseIntent(input.utterance, input.directAction, input.directWage);
  const now = new Date().toISOString();

  // Merge negotiated terms (meal, transport, startTime)
  if (input.termsPatch) {
    state.terms = { ...state.terms, ...input.termsPatch };
  }
  if (parsed.mealIncluded !== undefined) state.terms.mealIncluded = parsed.mealIncluded;
  if (parsed.transportIncluded !== undefined) state.terms.transportIncluded = parsed.transportIncluded;
  if (parsed.startTime) state.terms.startTime = parsed.startTime;

  // Record user utterance in transcript
  state.rounds.push({
    roundNumber: state.roundCount,
    speaker: input.role,
    proposedWage: parsed.proposedWage || state.currentOffer,
    action: parsed.intent,
    messageUr: input.utterance || (parsed.intent === 'accept' ? 'ہاں، ڈن ہے' : parsed.intent === 'reject' ? 'نہیں' : `${parsed.proposedWage} روپے`),
    messageEn: input.utterance || parsed.intent,
    terms: { ...state.terms },
    timestamp: now,
  });

  // Handle explicit rejection
  if (parsed.intent === 'reject') {
    state.status = 'declined';
    state.updatedAt = now;
    setNegotiationState(state);

    const msgUr = 'شکریہ! اس بار معاملہ طے نہیں ہو سکا۔ ہم اگلے دستیاب مزدور کی تجویز دے رہے ہیں۔';
    const msgEn = 'Thank you! This offer was declined. We will recommend the next ranked worker.';

    addAgentLog({
      agentName: 'NegotiationAgent',
      action: 'negotiation_declined',
      inputSummary: `${input.role} declined offer at Rs ${state.currentOffer}`,
      outputSummary: 'Closed politely with status=declined; offering next ranked worker',
      relatedId: state.id,
      actorUid: input.actorUid,
    });

    return {
      negotiation: state,
      agentPromptToWorkerUr: 'کوئی بات نہیں! آپ کا شکریہ، آئندہ بہتر کام کے لیے رابطہ کریں گے۔',
      agentPromptToWorkerEn: 'No problem! Thank you, we will reach out with more matching jobs.',
      agentPromptToContractorUr: msgUr,
      agentPromptToContractorEn: msgEn,
      dealLocked: false,
      noDeal: true,
      recommendNextWorker: true,
    };
  }

  // Handle counter-offer
  if (parsed.intent === 'counter' && parsed.proposedWage) {
    const requested = Math.max(500, Math.min(30000, roundToFifty(parsed.proposedWage)));
    const nextRound = state.roundCount + 1;

    // Guardrail: max 3 counter rounds
    if (nextRound > MAX_COUNTER_ROUNDS) {
      state.status = 'no_deal';
      state.updatedAt = now;
      setNegotiationState(state);

      const closeUr = 'معذرت، 3 راؤنڈز کے بعد دونوں فریق ایک ریٹ پر متفق نہیں ہو سکے۔ ہم اگلا بہترین مزدور دکھا رہے ہیں۔';
      const closeEn = 'Sorry, after 3 rounds both sides could not agree on a rate. Offering the next ranked worker.';

      state.rounds.push({
        roundNumber: state.roundCount,
        speaker: input.role === 'worker' ? 'agent_to_worker' : 'agent_to_contractor',
        proposedWage: state.currentOffer,
        action: 'reject',
        messageUr: closeUr,
        messageEn: closeEn,
        timestamp: now,
      });

      addAgentLog({
        agentName: 'NegotiationAgent',
        action: 'no_deal_max_rounds',
        inputSummary: `Round limit (${MAX_COUNTER_ROUNDS}) reached; requested Rs ${requested}`,
        outputSummary: 'Closed politely with status=no_deal without revealing private limits',
        relatedId: state.id,
        actorUid: input.actorUid,
      });

      return {
        negotiation: state,
        agentPromptToWorkerUr: 'معذرت، 3 راؤنڈز میں ریٹ طے نہیں ہو سکا۔ آپ کا شکریہ!',
        agentPromptToWorkerEn: 'Sorry, we could not reach a deal in 3 rounds. Thank you!',
        agentPromptToContractorUr: closeUr,
        agentPromptToContractorEn: closeEn,
        dealLocked: false,
        noDeal: true,
        recommendNextWorker: true,
      };
    }

    // Compute polite next offer strictly respecting private guardrails (never reveal the other party's limit!)
    let nextProposed = requested;
    if (input.role === 'worker') {
      state.workerAccepted = false;
      state.contractorAccepted = false;
      if (requested <= limit.contractorMaxBudget && requested >= limit.workerMinWage) {
        nextProposed = requested;
        state.workerAccepted = true;
      } else if (limit.workerMinWage <= limit.contractorMaxBudget) {
        // Overlap exists! Nudge cleanly toward fair midpoint inside overlap
        nextProposed = roundToFifty((limit.workerMinWage + limit.contractorMaxBudget) / 2);
      } else {
        // No overlap: step modestly without revealing contractor's max
        nextProposed = roundToFifty(Math.min(requested, state.currentOffer + 200));
      }
    } else {
      // Contractor countered
      state.workerAccepted = false;
      state.contractorAccepted = false;
      if (requested >= limit.workerMinWage && requested <= limit.contractorMaxBudget) {
        nextProposed = requested;
        state.contractorAccepted = true;
      } else if (limit.workerMinWage <= limit.contractorMaxBudget) {
        nextProposed = roundToFifty((limit.workerMinWage + limit.contractorMaxBudget) / 2);
      } else {
        nextProposed = roundToFifty(Math.max(requested, state.currentOffer - 150));
      }
    }

    state.currentOffer = nextProposed;
    state.roundCount = nextRound;
    state.updatedAt = now;

    const termsTextUr = `${state.terms.mealIncluded ? 'کھانا شامل، ' : ''}${state.terms.transportIncluded ? 'کرایہ شامل، ' : ''}صبح ${state.terms.startTime}`;
    const termsTextEn = `${state.terms.mealIncluded ? 'meal included, ' : ''}${state.terms.transportIncluded ? 'transport included, ' : ''}start ${state.terms.startTime}`;

    const toWorkerUr = `راؤنڈ ${nextRound}/3: نئی تجویز ${nextProposed} روپے روزانہ (${termsTextUr}) ہے۔ کیا ہاں، ڈن کریں یا کتنا؟`;
    const toWorkerEn = `Round ${nextRound}/3: New proposal is Rs ${nextProposed}/day (${termsTextEn}). Say "Haan, done" or counter?`;
    const toContractorUr = `راؤنڈ ${nextRound}/3: ${state.workerName} سے بات کے بعد نئی تجویز ${nextProposed} روپے روزانہ (${termsTextUr}) ہے۔ کیا ہاں، ڈن کریں؟`;
    const toContractorEn = `Round ${nextRound}/3: After checking with ${state.workerName}, new proposal is Rs ${nextProposed}/day (${termsTextEn}). Confirm?`;

    state.rounds.push({
      roundNumber: nextRound,
      speaker: input.role === 'worker' ? 'agent_to_contractor' : 'agent_to_worker',
      proposedWage: nextProposed,
      action: 'propose',
      messageUr: input.role === 'worker' ? toContractorUr : toWorkerUr,
      messageEn: input.role === 'worker' ? toContractorEn : toWorkerEn,
      terms: { ...state.terms },
      timestamp: now,
    });

    setNegotiationState(state);

    addAgentLog({
      agentName: 'NegotiationAgent',
      action: `counter_round_${nextRound}`,
      inputSummary: `${input.role} proposed Rs ${requested}`,
      outputSummary: `Shuttle counter proposed Rs ${nextProposed}/day (round ${nextRound}/3)`,
      relatedId: state.id,
      actorUid: input.actorUid,
    });

    return {
      negotiation: state,
      agentPromptToWorkerUr: toWorkerUr,
      agentPromptToWorkerEn: toWorkerEn,
      agentPromptToContractorUr: toContractorUr,
      agentPromptToContractorEn: toContractorEn,
      dealLocked: false,
      noDeal: false,
    };
  }

  // Handle acceptance
  if (parsed.intent === 'accept') {
    // HARD GUARDRAIL: Never let a party accept a rate violating their own private constraint!
    if (input.role === 'worker' && state.currentOffer < limit.workerMinWage) {
      const guardUr = `معذرت، ${state.currentOffer} روپے آپ کی کم از کم دیہاڑی سے کم ہیں۔ براہ کرم مناسب ریٹ بتائیں۔`;
      const guardEn = `Guardrail: Rs ${state.currentOffer} is below your minimum daily wage. Please suggest an acceptable rate.`;
      return {
        negotiation: state,
        agentPromptToWorkerUr: guardUr,
        agentPromptToWorkerEn: guardEn,
        agentPromptToContractorUr: `مزدور ابھی ریٹ پر غور کر رہا ہے۔`,
        agentPromptToContractorEn: `Worker is still considering the rate.`,
        dealLocked: false,
        noDeal: false,
      };
    }

    if (input.role === 'contractor' && state.currentOffer > limit.contractorMaxBudget) {
      const guardUr = `معذرت، ${state.currentOffer} روپے آپ کے طے شدہ بجٹ سے زیادہ ہیں۔ براہ کرم اپنا بجٹ یا نیا ریٹ بتائیں۔`;
      const guardEn = `Guardrail: Rs ${state.currentOffer} exceeds your maximum budget. Please suggest a rate within budget.`;
      return {
        negotiation: state,
        agentPromptToWorkerUr: `ٹھیکیدار ریٹ کی تصدیق کر رہا ہے۔`,
        agentPromptToWorkerEn: `Contractor is confirming the rate.`,
        agentPromptToContractorUr: guardUr,
        agentPromptToContractorEn: guardEn,
        dealLocked: false,
        noDeal: false,
      };
    }

    if (input.role === 'worker') state.workerAccepted = true;
    if (input.role === 'contractor') state.contractorAccepted = true;

    // Both accepted AND strictly inside [workerMinWage, contractorMaxBudget]!
    if (state.workerAccepted && state.contractorAccepted) {
      if (state.currentOffer < limit.workerMinWage || state.currentOffer > limit.contractorMaxBudget) {
        state.status = 'no_deal';
        state.updatedAt = now;
        setNegotiationState(state);
        return {
          negotiation: state,
          agentPromptToWorkerUr: 'معذرت، دونوں فریق کی حدود میں مطابقت نہیں ہو سکی۔',
          agentPromptToWorkerEn: 'Sorry, private limits did not overlap.',
          agentPromptToContractorUr: 'معذرت، ریٹ پر اتفاق نہ ہو سکا۔ ہم اگلا مزدور تجویز کر رہے ہیں۔',
          agentPromptToContractorEn: 'Sorry, limits did not overlap. Offering the next ranked worker.',
          dealLocked: false,
          noDeal: true,
          recommendNextWorker: true,
        };
      }

      // Idempotent deal lock check
      const alreadyLocked = isOfferAlreadyLocked(state.offerId);
      if (!alreadyLocked) {
        markOfferLocked(state.offerId);
      }

      state.status = 'confirmed';
      state.updatedAt = now;
      if (input.jobDate) {
        bookSeededWorkerDate(state.workerId, input.jobDate);
      }

      const lockUr = `مبارک ہو! ڈیل پکی ہو گئی ہے۔ حتمی دیہاڑی ${state.currentOffer} روپے روزانہ، وقت صبح ${state.terms.startTime}۔ دونوں فریق کو اطلاع بھیج دی گئی ہے۔`;
      const lockEn = `Deal confirmed! Final wage Rs ${state.currentOffer}/day, start ${state.terms.startTime}. Both sides have been notified.`;

      state.rounds.push({
        roundNumber: state.roundCount,
        speaker: 'agent_to_contractor',
        proposedWage: state.currentOffer,
        action: 'accept',
        messageUr: lockUr,
        messageEn: lockEn,
        terms: { ...state.terms },
        timestamp: now,
      });

      setNegotiationState(state);

      // Dispatch via clean NotificationAdapter interface (in-app + TTS, extensible to SMS/telephony)
      const n1 = await notificationAdapter.send({
        toUid: state.workerId,
        fromUid: state.contractorId,
        type: 'deal_confirmed',
        titleUr: 'ڈیل پکی ہو گئی!',
        titleEn: 'Deal Confirmed!',
        messageUr: lockUr,
        messageEn: lockEn,
        relatedId: state.offerId,
      });
      const n2 = await notificationAdapter.send({
        toUid: state.contractorId,
        fromUid: state.workerId,
        type: 'deal_confirmed',
        titleUr: 'ڈیل پکی ہو گئی!',
        titleEn: 'Deal Confirmed!',
        messageUr: lockUr,
        messageEn: lockEn,
        relatedId: state.offerId,
      });

      addAgentLog({
        agentName: 'NegotiationAgent',
        action: 'lock_deal',
        inputSummary: `Both parties accepted Rs ${state.currentOffer}/day on round ${state.roundCount}`,
        outputSummary: `Locked deal (idempotent=${alreadyLocked ? 'reused' : 'new'}) @ Rs ${state.currentOffer}, notified via ${n1.channel}`,
        relatedId: state.id,
        actorUid: input.actorUid,
      });

      return {
        negotiation: state,
        agentPromptToWorkerUr: lockUr,
        agentPromptToWorkerEn: lockEn,
        agentPromptToContractorUr: lockUr,
        agentPromptToContractorEn: lockEn,
        dealLocked: true,
        noDeal: false,
        finalWage: state.currentOffer,
        notificationsDispatched: [
          { toUid: state.workerId, messageUr: lockUr, messageEn: lockEn, channel: n1.channel },
          { toUid: state.contractorId, messageUr: lockUr, messageEn: lockEn, channel: n2.channel },
        ],
      };
    }

    // One side accepted; wait for other side
    state.updatedAt = now;
    setNegotiationState(state);

    const waitingUr =
      input.role === 'worker'
        ? `آپ نے ${state.currentOffer} روپے پر ہاں کہہ دیا ہے۔ اب ٹھیکیدار کی تصدیق کا انتظار ہے۔`
        : `آپ نے ${state.currentOffer} روپے پر ہاں کہہ دیا ہے۔ اب ${state.workerName} کی تصدیق کا انتظار ہے۔`;
    const otherPromptUr = `دوسری طرف سے ${state.currentOffer} روپے روزانہ پر ہاں آ گئی ہے۔ کیا آپ بھی "ہاں، ڈن" کریں گے؟`;
    const otherPromptEn = `The other party accepted Rs ${state.currentOffer}/day. Will you also confirm ("Haan, done")?`;

    return {
      negotiation: state,
      agentPromptToWorkerUr: input.role === 'worker' ? waitingUr : otherPromptUr,
      agentPromptToWorkerEn: input.role === 'worker' ? `You accepted Rs ${state.currentOffer}. Waiting for contractor.` : otherPromptEn,
      agentPromptToContractorUr: input.role === 'contractor' ? waitingUr : otherPromptUr,
      agentPromptToContractorEn: input.role === 'contractor' ? `You accepted Rs ${state.currentOffer}. Waiting for worker.` : otherPromptEn,
      dealLocked: false,
      noDeal: false,
    };
  }

  // Clarify fallback
  const clarifyUr = `معذرت، بات واضح نہیں ہوئی۔ موجودہ پیشکش ${state.currentOffer} روپے ہے۔ براہ کرم "ہاں، ڈن" بولیں یا اپنا ریٹ بتائیں۔`;
  const clarifyEn = `Sorry, I did not catch that. Current offer is Rs ${state.currentOffer}. Please say "Haan, done" or state a wage.`;

  return {
    negotiation: state,
    agentPromptToWorkerUr: clarifyUr,
    agentPromptToWorkerEn: clarifyEn,
    agentPromptToContractorUr: clarifyUr,
    agentPromptToContractorEn: clarifyEn,
    dealLocked: false,
    noDeal: false,
  };
}

/**
 * Demo Mode helper: simulates the seeded worker's reply using their strictly server-side
 * private minimum wage and routes through the EXACT same Negotiation Agent!
 */
export async function simulateDemoWorkerTurn(negotiationId: string, jobDate: string | undefined, actorUid: string): Promise<NegotiationResponse> {
  const state = getNegotiationState(negotiationId);
  const limit = getPrivateLimit(negotiationId);
  if (!state || !limit) {
    throw new Error('Negotiation session not found.');
  }
  if (state.status !== 'active') {
    return processNegotiationTurn({
      negotiationId,
      role: 'worker',
      utterance: 'status',
      actorUid,
    });
  }

  // Simulated worker decides strictly using their private minimum wage
  if (state.currentOffer >= limit.workerMinWage) {
    return processNegotiationTurn({
      negotiationId,
      role: 'worker',
      utterance: `جی ٹھیک ہے، ${state.currentOffer} روپے پر ہاں، ڈن ہے!`,
      directAction: 'accept',
      jobDate,
      actorUid,
    });
  }

  // Otherwise worker counters slightly above or at their private minimum (never explicitly saying "my minimum is X")
  const desired = roundToFifty(
    state.roundCount >= 2 ? limit.workerMinWage : limit.workerMinWage + 200
  );
  return processNegotiationTurn({
    negotiationId,
    role: 'worker',
    utterance: `بھائی کام محنت والا ہے، کم سے کم ${desired} روپے کر دیں۔`,
    directAction: 'counter',
    directWage: desired,
    jobDate,
    actorUid,
  });
}
