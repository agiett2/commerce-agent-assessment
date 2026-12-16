import type { UIMessage } from 'ai';
import type { IProposal } from '../../agent/models/proposal.model.js';

/**
 * Types shared with the admin UI, which imports this file directly. Keep it free of runtime code.
 */

export type { IProposal };

export interface IDecision {
  proposalId: string;
  approved: boolean;
}

export type ChatMessage = UIMessage<
  unknown,
  {
    /** Agent to UI: render a confirmation card. */
    proposal: IProposal;
    /** UI to agent: the administrator's answer to a proposal. */
    decision: IDecision;
    /** Agent to UI: store data was modified, so anything on screen may be out of date. */
    storeChanged: Record<string, never>;
  }
>;
