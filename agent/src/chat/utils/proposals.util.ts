import { type Event, getFunctionCalls, getFunctionResponses } from '@google/adk';
import type { Content } from '@google/genai';
import type { IDecision, IProposal } from '../models/contract.model.js';
import { ChatError } from '../models/errors.model.js';

/** The name ADK gives to the function call that asks the client for a confirmation. */
const CONFIRMATION_CALL = 'adk_request_confirmation';

/**
 * The proposals that an event asks the administrator to confirm, each with the ID of its
 * confirmation call.
 */
export function proposalsIn(event: Event): IProposal[] {
  return getFunctionCalls(event)
    .filter((call) => call.name === CONFIRMATION_CALL)
    .map((call) => {
      const confirmation = call.args?.['toolConfirmation'] as { payload: Omit<IProposal, 'id'> };
      return { ...confirmation.payload, id: call.id ?? '' };
    });
}

/** The message that passes the administrator's Confirm or Decline back to ADK for the proposal. */
export function toDecisionContent({ proposalId, approved }: IDecision): Content {
  return {
    role: 'user',
    parts: [
      { functionResponse: { id: proposalId, name: CONFIRMATION_CALL, response: { confirmed: approved } } },
    ],
  };
}

/** The proposals that the administrator has neither confirmed nor declined. */
export function openProposalsIn(events: Event[]): IProposal[] {
  const answered = new Set(events.flatMap(getFunctionResponses).map(({ id }) => id));
  return events.flatMap(proposalsIn).filter(({ id }) => !answered.has(id));
}

/** Rejects decisions on unknown proposals, and double clicks on ones that were already answered. */
export function assertAwaitingDecision(events: Event[], proposalId: string): void {
  if (!events.some((event) => proposalsIn(event).some(({ id }) => id === proposalId))) {
    throw new ChatError(410, 'This proposal has expired. Please ask for the change again.');
  }
  if (events.some((event) => getFunctionResponses(event).some(({ id }) => id === proposalId))) {
    throw new ChatError(409, 'This proposal has already been answered.');
  }
}
