import type { ProvinceId } from './cities.ts';
import type { SkillId } from './taxonomy.ts';

export type UserRole = 'worker' | 'contractor';
export type AppLanguage = 'ur' | 'en';

export interface CustomCityInfo {
  name: string;
  province: ProvinceId;
  normalizedKey?: string;
}

export interface CustomSkillEntry {
  id: string;
  text: string;
  normalizedKey: string;
  mappedSkillId?: SkillId;
  isCustom: true;
}

export interface AddressParts {
  house?: string;
  street?: string;
  block?: string;
  locality?: string;
  landmark?: string;
}

export interface GeoCoords {
  lat: number;
  lng: number;
}

export interface WillingToWorkIn {
  scope: 'home_only' | 'cities' | 'province' | 'pakistan';
  cities: string[]; // up to 3 extra city names/IDs
}

export interface UserDoc {
  uid: string;
  role: UserRole;
  name: string;
  phone: string;
  language: AppLanguage;
  flagged: boolean;
  flagReason?: string;
  createdAt?: unknown;
}

export interface WorkerProfileDoc {
  uid: string;
  displayName: string;
  skills: SkillId[];
  customSkills?: CustomSkillEntry[];
  experienceYears: number;
  city: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  willingToWorkIn?: WillingToWorkIn;
  address?: string;
  addressParts?: AddressParts;
  localityHint?: string;
  showLocalityHint?: boolean;
  coords?: GeoCoords | null;
  wageMin: number;
  wageMax: number;
  availability: string[]; // e.g., ['Mon','Tue','Wed','Thu','Fri','Sat'] or ['daily']
  bookedDates?: string[]; // YYYY-MM-DD
  avgRating: number;
  ratingCount: number;
  jobsCompleted: number;
  completionRate: number; // 0..100
  noShows: number;
  isAvailable: boolean;
  flagged: boolean;
  isDemo?: boolean;
  introTranscript?: string;
  updatedAt?: unknown;
}

/** Public-safe worker profile for matching (NEVER contains private wageMin, phone, full address, or exact coords!) */
export interface PublicWorkerCard {
  uid: string;
  displayName: string;
  skills: SkillId[];
  customSkills?: CustomSkillEntry[];
  experienceYears: number;
  city: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  willingToWorkIn?: WillingToWorkIn;
  localityHint?: string; // Included ONLY when worker enabled showLocalityHint
  wageBandHint?: string; // e.g., "Rs 2,500–3,800" range hint or omitted
  availability: string[];
  bookedDates?: string[];
  avgRating: number;
  ratingCount: number;
  jobsCompleted: number;
  completionRate: number;
  noShows: number;
  isAvailable: boolean;
  flagged: boolean;
  isDemo?: boolean;
}

export interface ContractorProfileDoc {
  uid: string;
  displayName: string;
  businessName: string;
  city: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  customSkills?: CustomSkillEntry[];
  address?: string; // Public ONLY if showFullAddress === true
  addressParts?: AddressParts;
  localityHint?: string;
  showFullAddress?: boolean;
  avgRating: number;
  ratingCount: number;
  jobsPosted: number;
  jobsCompleted: number;
  flagged: boolean;
  updatedAt?: unknown;
}

export interface PrivateLocationDoc {
  ownerUid: string;
  address: string;
  addressParts?: AddressParts;
  localityHint?: string;
  coords?: GeoCoords | null;
  updatedAt?: unknown;
}

export type JobStatus =
  | 'draft'
  | 'open'
  | 'matching'
  | 'partially_filled'
  | 'paused'
  | 'filled'
  | 'completed'
  | 'closed'
  | 'expired'
  | 'hidden'
  | 'cancelled';

export type JobDurationUnit = 'one_day' | 'day' | 'week' | 'month';
export type DurationUnit = JobDurationUnit;
export type JobWageType = 'daily' | 'hourly' | 'fixed';
export type WageType = JobWageType;
export type JobUrgency = 'standard' | 'urgent';
export type RiskFlagLevel = 'none' | 'low' | 'medium' | 'high';

export interface JobExtras {
  meals: boolean;
  transport: boolean;
  tools: boolean;
  accommodation: boolean;
}

export interface JobDoc {
  id: string;
  contractorId: string;
  contractorName: string;
  skill: SkillId;
  headcount: number;
  filledCount: number;
  city: string;
  cityId?: string;
  province?: ProvinceId;
  customCity?: CustomCityInfo | null;
  address?: string; // Public ONLY when showFullAddressPublic === true; otherwise fetched via authorized private/location or offer/deal
  addressParts?: AddressParts;
  localityHint?: string;
  showFullAddressPublic?: boolean;
  date: string; // YYYY-MM-DD
  startTime: string; // e.g. "08:00"
  durationDays: number;
  offeredWage: number;
  notes: string;
  invitedWorkerIds: string[];
  status: JobStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  // Marketplace extensions
  title?: string;
  description?: string;
  skills?: SkillId[];
  customSkills?: CustomSkillEntry[];
  otherSkill?: string;
  durationValue?: number;
  durationUnit?: JobDurationUnit;
  startDate?: string; // YYYY-MM-DD
  landmark?: string;
  wageType?: JobWageType;
  wageMin?: number;
  wageMax?: number;
  extras?: JobExtras;
  urgency?: JobUrgency;
  imageCount?: number;
  coverThumb?: string;
  demoImages?: string[];
  viewsCount?: number;
  interestedCount?: number;
  expiresAt?: string;
  editedAt?: string;
  riskFlag?: RiskFlagLevel;
  riskReason?: string;
  contractorRating?: number;
  contractorJobsCompleted?: number;
  contractorVerified?: boolean;
  isDemo?: boolean;
}

export interface JobPrivateLocationDoc {
  jobId: string;
  contractorId: string;
  address: string;
  addressParts?: AddressParts;
  localityHint?: string;
  coords?: GeoCoords | null;
  updatedAt?: unknown;
}

export interface JobImageDoc {
  id: string;
  jobId: string;
  contractorId: string;
  index: number; // 0..3
  dataUrl: string;
  mimeType: string;
  createdAt?: unknown;
}

export type ApplicationStatus =
  | 'interested'
  | 'shortlisted'
  | 'declined'
  | 'withdrawn'
  | 'offered'
  | 'hired';

export interface ApplicationDoc {
  id: string;
  jobId: string;
  jobTitle: string;
  workerId: string;
  workerName: string;
  workerSkills: SkillId[];
  workerCustomSkills?: CustomSkillEntry[];
  workerCity: string;
  workerProvince?: ProvinceId;
  workerLocalityHint?: string;
  workerRating: number;
  workerJobsCompleted: number;
  contractorId: string;
  contractorName: string;
  message: string;
  status: ApplicationStatus;
  matchScore: number;
  matchReasonUr: string;
  matchReasonEn: string;
  distanceKm: number;
  conversationId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ConversationStatus = 'active' | 'blocked' | 'closed';

export interface ConversationDoc {
  id: string;
  jobId: string;
  jobTitle: string;
  jobWageSummary: string;
  jobStatus: JobStatus;
  participants: string[]; // [workerId, contractorId]
  workerId: string;
  workerName: string;
  contractorId: string;
  contractorName: string;
  lastMessage: string;
  lastMessageAt?: unknown;
  unreadCounts: Record<string, number>;
  status: ConversationStatus;
  blockedBy?: string;
  sharedPhones?: {
    worker?: string;
    contractor?: string;
  };
  messageCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  isDemo?: boolean;
}

export interface MessageDoc {
  id: string;
  conversationId: string;
  participants: string[];
  senderId: string;
  senderRole: 'worker' | 'contractor' | 'system';
  text: string;
  type: 'text' | 'system';
  masked?: boolean;
  flagged?: boolean;
  readBy: string[];
  createdAt?: unknown;
}

export interface SavedJobDoc {
  id: string; // `${workerId}_${jobId}`
  workerId: string;
  jobId: string;
  createdAt?: unknown;
}

export type ReportTargetType = 'job' | 'user' | 'conversation';
export type ReportStatus = 'open' | 'reviewed' | 'dismissed';

export interface ReportDoc {
  id: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
  details?: string;
  status: ReportStatus;
  createdAt?: unknown;
}

export type OfferStatus =
  | 'invited'
  | 'negotiating'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'no_deal';

export interface OfferDoc {
  id: string;
  jobId: string;
  workerId: string;
  workerName: string;
  contractorId: string;
  contractorName: string;
  skill: SkillId;
  customSkills?: CustomSkillEntry[];
  city: string;
  province?: ProvinceId;
  address?: string; // Revealed to the invited worker in the offer!
  localityHint?: string;
  date: string;
  startTime: string;
  durationDays: number;
  offeredWage: number;
  matchScore: number;
  matchReasonUr: string;
  matchReasonEn: string;
  distanceKm: number;
  isDemoWorker?: boolean;
  status: OfferStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DealTerms {
  startTime: string;
  mealIncluded: boolean;
  transportIncluded: boolean;
  notes?: string;
}

export type DealStatus = 'confirmed' | 'in_progress' | 'completed' | 'disputed' | 'cancelled';

export interface DealDoc {
  id: string;
  jobId: string;
  offerId: string;
  workerId: string;
  workerName: string;
  contractorId: string;
  contractorName: string;
  skill: SkillId;
  customSkills?: CustomSkillEntry[];
  city: string;
  province?: ProvinceId;
  address?: string;
  localityHint?: string;
  date: string;
  startTime: string;
  durationDays: number;
  finalWage: number;
  terms: DealTerms;
  status: DealStatus;
  lockedAt?: unknown;
  updatedAt?: unknown;
}

export interface NegotiationRound {
  roundNumber: number;
  speaker: 'agent_to_worker' | 'worker' | 'agent_to_contractor' | 'contractor';
  proposedWage: number;
  action: 'propose' | 'accept' | 'counter' | 'reject' | 'clarify';
  messageUr: string;
  messageEn: string;
  terms?: Partial<DealTerms>;
  timestamp: string;
}

export type NegotiationStatus = 'active' | 'confirmed' | 'no_deal' | 'declined';

export interface NegotiationDoc {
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SentimentLabel = 'positive' | 'neutral' | 'negative' | 'abusive';

export interface RatingDoc {
  id: string;
  dealId: string;
  fromUid: string;
  toUid: string;
  fromRole: 'worker' | 'contractor';
  stars: number;
  comment: string;
  sentiment: SentimentLabel;
  flaggedLanguage: boolean;
  createdAt?: unknown;
}

export interface DisputeStatement {
  byUid: string;
  byRole: 'worker' | 'contractor';
  text: string;
  createdAt: string;
}

export type DisputeStatus = 'open' | 'awaiting_other_party' | 'resolved' | 'escalated';

export interface DisputeDoc {
  id: string;
  dealId: string;
  workerId: string;
  contractorId: string;
  filedByUid: string;
  statements: DisputeStatement[];
  summary: string;
  resolution: string;
  status: DisputeStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type NotificationType =
  | 'offer'
  | 'negotiation'
  | 'deal_confirmed'
  | 'no_deal'
  | 'rating_due'
  | 'dispute'
  | 'flag'
  | 'message'
  | 'applicant'
  | 'urgent_job'
  | 'job_updated'
  | 'listing_filled'
  | 'listing_expiring';

export interface NotificationDoc {
  id: string;
  toUid: string;
  fromUid: string;
  type: NotificationType;
  titleUr: string;
  titleEn: string;
  messageUr: string;
  messageEn: string;
  relatedId: string;
  read: boolean;
  ttsSpoken?: boolean;
  createdAt?: unknown;
}

export type AgentName =
  | 'Orchestrator'
  | 'OnboardingAgent'
  | 'JobIntakeAgent'
  | 'MatchingAgent'
  | 'NegotiationAgent'
  | 'TrustAgent';

export interface AgentLogEntry {
  id: string;
  agentName: AgentName;
  action: string;
  inputSummary: string;
  outputSummary: string;
  relatedId: string;
  actorUid?: string;
  createdAt: string;
}

export interface MatchCandidateResult {
  worker: PublicWorkerCard;
  score: number;
  distanceKm: number;
  breakdown: {
    proximity: number;
    rating: number;
    completion: number;
    experience: number;
    availability: number;
    wageFit: number;
  };
  reasonUr: string;
  reasonEn: string;
}
