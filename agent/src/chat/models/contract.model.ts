import type { UIMessage } from 'ai';
import type { Proposal } from '../../agent/models/proposal.model.js';

/**
 * Types shared with the admin UI, which imports this file directly. Keep it free of runtime code.
 */

export type { Proposal };

export interface Decision {
  proposalId: string;
  approved: boolean;
}

export type ChatMessage = UIMessage<
  unknown,
  {
    /** Agent to UI: render a confirmation card. */
    proposal: Proposal;
    /** UI to agent: the administrator's answer to a proposal. */
    decision: Decision;
    /** Agent to UI: store data was modified, so anything on screen may be out of date. */
    storeChanged: Record<string, never>;
  }
>;
