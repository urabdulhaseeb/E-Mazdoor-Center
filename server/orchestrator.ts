import { type OnboardingInput, runOnboardingAgent } from './agents/onboardingAgent.ts';
import { type JobIntakeInput, runJobIntakeAgent } from './agents/jobIntakeAgent.ts';
import {
  type ListingDraftCheckInput,
  type ListingVoiceFillInput,
  runListingDraftCheck,
  runListingVoiceFill,
} from './agents/listingAssistantAgent.ts';
import { type MatchingRequestInput, runMatchingAgent } from './agents/matchingAgent.ts';
import {
  type NegotiationStepInput,
  processNegotiationTurn,
  simulateDemoWorkerTurn,
  startNegotiation,
  type StartNegotiationInput,
} from './agents/negotiationAgent.ts';
import {
  type MediateDisputeInput,
  type RateDealInput,
  type ScanListingInput,
  type ScanMessageInput,
  runDisputeMediationAgent,
  runListingTrustScan,
  runMessageTrustScan,
  runTrustRatingAgent,
} from './agents/trustAgent.ts';
import { addAgentLog } from './store.ts';

export type OrchestratorRequest =
  | { type: 'onboarding'; payload: OnboardingInput }
  | { type: 'job_intake'; payload: JobIntakeInput }
  | { type: 'listing_voice_fill'; payload: ListingVoiceFillInput }
  | { type: 'listing_draft_check'; payload: ListingDraftCheckInput }
  | { type: 'matching'; payload: MatchingRequestInput }
  | { type: 'negotiation_start'; payload: StartNegotiationInput }
  | { type: 'negotiation_step'; payload: NegotiationStepInput }
  | { type: 'negotiation_demo_worker'; payload: { negotiationId: string; jobDate?: string; actorUid: string } }
  | { type: 'trust_rate'; payload: RateDealInput }
  | { type: 'trust_dispute'; payload: MediateDisputeInput }
  | { type: 'trust_scan_listing'; payload: ScanListingInput }
  | { type: 'trust_scan_message'; payload: ScanMessageInput };

export async function dispatchToAgent(request: OrchestratorRequest) {
  const relatedId =
    'jobId' in request.payload && typeof request.payload.jobId === 'string'
      ? request.payload.jobId
      : 'negotiationId' in request.payload && typeof request.payload.negotiationId === 'string'
        ? request.payload.negotiationId
        : 'conversationId' in request.payload && typeof request.payload.conversationId === 'string'
          ? request.payload.conversationId
          : 'dealId' in request.payload && typeof request.payload.dealId === 'string'
            ? request.payload.dealId
            : request.payload.actorUid;

  addAgentLog({
    agentName: 'Orchestrator',
    action: `route_${request.type}`,
    inputSummary: `Routing ${request.type} request for user ${request.payload.actorUid.slice(0, 12)}`,
    outputSummary: `Dispatched to target agent`,
    relatedId,
    actorUid: request.payload.actorUid,
  });

  switch (request.type) {
    case 'onboarding':
      return runOnboardingAgent(request.payload);
    case 'job_intake':
      return runJobIntakeAgent(request.payload);
    case 'listing_voice_fill':
      return runListingVoiceFill(request.payload);
    case 'listing_draft_check':
      return runListingDraftCheck(request.payload);
    case 'matching':
      return runMatchingAgent(request.payload);
    case 'negotiation_start':
      return startNegotiation(request.payload);
    case 'negotiation_step':
      return processNegotiationTurn(request.payload);
    case 'negotiation_demo_worker':
      return simulateDemoWorkerTurn(request.payload.negotiationId, request.payload.jobDate, request.payload.actorUid);
    case 'trust_rate':
      return runTrustRatingAgent(request.payload);
    case 'trust_dispute':
      return runDisputeMediationAgent(request.payload);
    case 'trust_scan_listing':
      return runListingTrustScan(request.payload);
    case 'trust_scan_message':
      return runMessageTrustScan(request.payload);
  }
}
