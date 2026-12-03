import crypto from 'node:crypto';
import type { AgentLogEntry, AgentName, DealTerms, NegotiationRound, NegotiationStatus, ReportDoc } from '../shared/types.ts';
import { INITIAL_SEEDED_WORKERS, type SeededWorkerInternal, stripSeededPrivateFields } from './data/seededWorkers.ts';
import {
  buildInitialSeededConversations,
  buildInitialSeededListings,
  type SeededConversationBundle,
  type SeededMarketplaceListing,
} from './data/seededMarketplace.ts';

/**
 * Strictly server-only private constraints per negotiation.
 * NEVER serialized in any HTTP response to either worker or contractor.
 */
export interface PrivateNegotiationLimit {
  negotiationId: string;
  offerId: string;
  jobId: string;
  workerId: string;
  contractorId: string;
  contractorMaxBudget: number;
  workerMinWage: number;
  updatedAt: string;
}

export interface ServerNegotiationState {
  id: string;
  offerId: string;
  jobId: string;
  workerId: string;
  workerName: string;
  contractorId: string;
  contractorName: string;
  currentOffer: number;
  roundCount: number;
  workerAccepted: boolean;
  contractorAccepted: boolean;
  terms: DealTerms;
  rounds: NegotiationRound[];
  status: NegotiationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FlagRecord {
  uid: string;
  name: string;
  role: 'worker' | 'contractor';
  flagged: boolean;
  reason: string;
  lowRatingCount: number;
  noShowCount: number;
  disputeCount: number;
  abusiveCount: number;
  updatedAt: string;
}

/**
 * Clean adapter interface for future SMS / Telephony provider (Twilio, Telenor, Jazz, etc.).
 * Currently dispatches in-app + TTS confirmation payloads without real telephony.
 */
export interface NotificationPayload {
  toUid: string;
  fromUid: string;
  type: 'offer' | 'negotiation' | 'deal_confirmed' | 'no_deal' | 'rating_due' | 'dispute' | 'flag';
  titleUr: string;
  titleEn: string;
  messageUr: string;
  messageEn: string;
  relatedId: string;
}

export interface NotificationDeliveryAdapter {
  readonly channelName: string;
  send(payload: NotificationPayload): Promise<{ delivered: boolean; channel: string; id: string }>;
}

class InAppVoiceNotificationAdapter implements NotificationDeliveryAdapter {
  readonly channelName = 'in_app_tts';
  async send(payload: NotificationPayload) {
    const id = `notif_${crypto.randomUUID().slice(0, 12)}`;
    return { delivered: true, channel: this.channelName, id };
  }
}

export const notificationAdapter: NotificationDeliveryAdapter = new InAppVoiceNotificationAdapter();

// ================= SERVER-AUTHORITATIVE STATE =================

const agentLogs: AgentLogEntry[] = [];
const privateLimits = new Map<string, PrivateNegotiationLimit>();
const negotiations = new Map<string, ServerNegotiationState>();
const lockedOfferIds = new Set<string>();
const flagRegistry = new Map<string, FlagRecord>();
let seededWorkers: SeededWorkerInternal[] = structuredClone(INITIAL_SEEDED_WORKERS);
let demoDataEnabled = true;

export function addAgentLog(entry: {
  agentName: AgentName;
  action: string;
  inputSummary: string;
  outputSummary: string;
  relatedId: string;
  actorUid?: string;
}): AgentLogEntry {
  const log: AgentLogEntry = {
    id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    agentName: entry.agentName,
    action: entry.action.slice(0, 100),
    inputSummary: entry.inputSummary.slice(0, 500),
    outputSummary: entry.outputSummary.slice(0, 500),
    relatedId: entry.relatedId.slice(0, 128),
    actorUid: entry.actorUid,
    createdAt: new Date().toISOString(),
  };
  agentLogs.unshift(log);
  if (agentLogs.length > 200) {
    agentLogs.length = 200;
  }
  return log;
}

export function getAgentLogs(limit = 60): AgentLogEntry[] {
  return agentLogs.slice(0, limit);
}

// Private Limits (SERVER ONLY)
export function setPrivateLimit(limit: PrivateNegotiationLimit): void {
  privateLimits.set(limit.negotiationId, limit);
}

export function getPrivateLimit(negotiationId: string): PrivateNegotiationLimit | undefined {
  return privateLimits.get(negotiationId);
}

// Negotiation Sessions (Sanitized for clients)
export function setNegotiationState(state: ServerNegotiationState): void {
  negotiations.set(state.id, state);
}

export function getNegotiationState(negotiationId: string): ServerNegotiationState | undefined {
  return negotiations.get(negotiationId);
}

export function isOfferAlreadyLocked(offerId: string): boolean {
  return lockedOfferIds.has(offerId);
}

export function markOfferLocked(offerId: string): void {
  lockedOfferIds.add(offerId);
}

// Seeded Demo Workers
export function getSeededWorkersInternal(): SeededWorkerInternal[] {
  if (!demoDataEnabled) return [];
  return seededWorkers.map((w) => {
    const flag = flagRegistry.get(w.uid);
    return flag ? { ...w, flagged: flag.flagged } : w;
  });
}

export function getSeededWorkersPublic() {
  return getSeededWorkersInternal().map(stripSeededPrivateFields);
}

export function findSeededWorkerInternal(uid: string): SeededWorkerInternal | undefined {
  return seededWorkers.find((w) => w.uid === uid);
}

export function bookSeededWorkerDate(uid: string, date: string): void {
  const found = seededWorkers.find((w) => w.uid === uid);
  if (found) {
    found.bookedDates = Array.from(new Set([...(found.bookedDates || []), date]));
  }
}

export function loadDemoData(): { count: number; listingsCount: number } {
  demoDataEnabled = true;
  seededWorkers = structuredClone(INITIAL_SEEDED_WORKERS);
  resetSeededMarketplace();
  addAgentLog({
    agentName: 'Orchestrator',
    action: 'load_demo_data',
    inputSummary: 'Admin requested demo worker & marketplace seed',
    outputSummary: `Loaded ${seededWorkers.length} workers and ${seededListings.length} live Karachi/Lahore listings`,
    relatedId: 'demo_seed',
  });
  return { count: seededWorkers.length, listingsCount: seededListings.length };
}

export function resetDemoData(): { count: number; listingsCount: number } {
  seededWorkers = structuredClone(INITIAL_SEEDED_WORKERS);
  resetSeededMarketplace();
  demoDataEnabled = true;
  privateLimits.clear();
  negotiations.clear();
  lockedOfferIds.clear();
  flagRegistry.clear();
  safetyReports.length = 0;
  listingPublishTimestamps.clear();
  applicationTimestamps.clear();
  messageTimestamps.clear();
  agentLogs.length = 0;
  addAgentLog({
    agentName: 'Orchestrator',
    action: 'reset_demo_data',
    inputSummary: 'Demo state reset requested',
    outputSummary: `Reset completed with ${seededWorkers.length} clean workers and ${seededListings.length} demo listings`,
    relatedId: 'demo_reset',
  });
  return { count: seededWorkers.length, listingsCount: seededListings.length };
}

// Trust Agent Flags Registry
export function getFlagRecord(uid: string): FlagRecord | undefined {
  return flagRegistry.get(uid);
}

export function getAllFlagRecords(): FlagRecord[] {
  return Array.from(flagRegistry.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getFlaggedUidSet(): Set<string> {
  const set = new Set<string>();
  for (const [uid, rec] of flagRegistry.entries()) {
    if (rec.flagged) set.add(uid);
  }
  return set;
}

export function recordTrustSignal(params: {
  uid: string;
  name: string;
  role: 'worker' | 'contractor';
  lowRating?: boolean;
  noShow?: boolean;
  dispute?: boolean;
  abusive?: boolean;
  reasonHint?: string;
}): FlagRecord {
  const existing = flagRegistry.get(params.uid) || {
    uid: params.uid,
    name: params.name,
    role: params.role,
    flagged: false,
    reason: '',
    lowRatingCount: 0,
    noShowCount: 0,
    disputeCount: 0,
    abusiveCount: 0,
    updatedAt: new Date().toISOString(),
  };

  if (params.lowRating) existing.lowRatingCount += 1;
  if (params.noShow) existing.noShowCount += 1;
  if (params.dispute) existing.disputeCount += 1;
  if (params.abusive) existing.abusiveCount += 1;

  const reasons: string[] = [];
  if (existing.abusiveCount >= 1) reasons.push('Abusive language detected in review');
  if (existing.noShowCount >= 2) reasons.push(`Repeated no-shows (${existing.noShowCount})`);
  if (existing.lowRatingCount >= 2) reasons.push(`Repeated low ratings (${existing.lowRatingCount})`);
  if (existing.disputeCount >= 2) reasons.push(`Repeated disputes (${existing.disputeCount})`);

  if (reasons.length > 0) {
    existing.flagged = true;
    existing.reason = reasons.join('; ');
  } else if (params.reasonHint && existing.flagged) {
    existing.reason = params.reasonHint;
  }

  existing.updatedAt = new Date().toISOString();
  flagRegistry.set(params.uid, existing);

  // Sync seeded worker if applicable
  const seeded = seededWorkers.find((w) => w.uid === params.uid);
  if (seeded) {
    seeded.flagged = existing.flagged;
  }

  return existing;
}

export function setFlagStatusByAdmin(uid: string, flagged: boolean, reason?: string, name?: string, role: 'worker' | 'contractor' = 'worker'): FlagRecord {
  const existing = flagRegistry.get(uid) || {
    uid,
    name: name || uid,
    role,
    flagged,
    reason: reason || (flagged ? 'Flagged by admin' : 'Cleared by admin'),
    lowRatingCount: 0,
    noShowCount: 0,
    disputeCount: 0,
    abusiveCount: 0,
    updatedAt: new Date().toISOString(),
  };
  existing.flagged = flagged;
  existing.reason = reason || (flagged ? 'Confirmed by admin' : 'Cleared by admin review');
  existing.updatedAt = new Date().toISOString();
  flagRegistry.set(uid, existing);

  const seeded = seededWorkers.find((w) => w.uid === uid);
  if (seeded) {
    seeded.flagged = flagged;
  }
  return existing;
}

// ================= MARKETPLACE SEEDED DATA, REPORTS & ANTI-SPAM LIMITS =================
let seededListings: SeededMarketplaceListing[] = buildInitialSeededListings();
let seededConversations: SeededConversationBundle[] = buildInitialSeededConversations();
const safetyReports: ReportDoc[] = [];

// Sliding-window counters for anti-spam rate limits
const listingPublishTimestamps = new Map<string, number[]>();
const applicationTimestamps = new Map<string, number[]>();
const messageTimestamps = new Map<string, number[]>();

export function getSeededMarketplaceData(): {
  listings: SeededMarketplaceListing[];
  conversations: SeededConversationBundle[];
} {
  if (!demoDataEnabled) return { listings: [], conversations: [] };
  return { listings: seededListings, conversations: seededConversations };
}

export function resetSeededMarketplace(): void {
  seededListings = buildInitialSeededListings();
  seededConversations = buildInitialSeededConversations();
}

export function checkMarketplaceRateLimit(
  action: 'publish_listing' | 'apply_job' | 'send_message',
  uid: string,
  currentOpenCount = 0
): { allowed: boolean; reasonUr?: string; reasonEn?: string } {
  const now = Date.now();
  if (action === 'publish_listing') {
    if (currentOpenCount >= 20) {
      return {
        allowed: false,
        reasonUr: 'آپ کے پاس پہلے سے 20 کھلے اشتہارات موجود ہیں۔ نیا شائع کرنے سے پہلے کسی پرانے کو بند کریں۔',
        reasonEn: 'You already have 20 active listings. Close or pause an older listing first.',
      };
    }
    const dayAgo = now - 24 * 3600_000;
    const list = (listingPublishTimestamps.get(uid) || []).filter((t) => t > dayAgo);
    if (list.length >= 10) {
      return {
        allowed: false,
        reasonUr: 'آج 10 اشتہارات کی حد پوری ہو گئی ہے۔ کل دوبارہ کوشش کریں۔',
        reasonEn: 'Daily limit of 10 published listings reached. Please try again tomorrow.',
      };
    }
    list.push(now);
    listingPublishTimestamps.set(uid, list);
    return { allowed: true };
  }

  if (action === 'apply_job') {
    const dayAgo = now - 24 * 3600_000;
    const list = (applicationTimestamps.get(uid) || []).filter((t) => t > dayAgo);
    if (list.length >= 30) {
      return {
        allowed: false,
        reasonUr: 'آج 30 درخواستوں کی حد پوری ہو گئی ہے۔ کل مزید کاموں پر درخواست دیں۔',
        reasonEn: 'Daily limit of 30 job applications reached. Please try again tomorrow.',
      };
    }
    list.push(now);
    applicationTimestamps.set(uid, list);
    return { allowed: true };
  }

  // send_message: max 20 messages per minute
  const minAgo = now - 60_000;
  const list = (messageTimestamps.get(uid) || []).filter((t) => t > minAgo);
  if (list.length >= 20) {
    return {
      allowed: false,
      reasonUr: 'بہت تیز پیغامات بھیجے جا رہے ہیں۔ براہ کرم ایک منٹ انتظار کریں۔',
      reasonEn: 'Too many messages sent too fast. Please wait a minute.',
    };
  }
  list.push(now);
  messageTimestamps.set(uid, list);
  return { allowed: true };
}

export function addSafetyReport(report: Omit<ReportDoc, 'id' | 'status' | 'createdAt'>): ReportDoc {
  const rec: ReportDoc = {
    id: `rep_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ...report,
    status: 'open',
    createdAt: new Date().toISOString(),
  };
  safetyReports.unshift(rec);
  if (safetyReports.length > 200) safetyReports.length = 200;
  addAgentLog({
    agentName: 'TrustAgent',
    action: 'user_report_filed',
    inputSummary: `Report on ${report.targetType} ${report.targetId}: ${report.reason.slice(0, 80)}`,
    outputSummary: `Queued report ${rec.id} for admin review`,
    relatedId: report.targetId,
    actorUid: report.reporterId,
  });
  return rec;
}

export function getAllSafetyReports(): ReportDoc[] {
  return safetyReports;
}

export function updateSafetyReportStatus(reportId: string, status: 'reviewed' | 'dismissed'): ReportDoc | null {
  const found = safetyReports.find((r) => r.id === reportId);
  if (!found) return null;
  found.status = status;
  return found;
}

