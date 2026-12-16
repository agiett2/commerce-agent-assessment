import type { UIMessage } from 'ai';

/**
 * Types shared with the admin UI, which imports this file directly. Keep it free of runtime code.
 */

export interface Change {
  field: string;
  from: string;
  to: string;
}

/** A change the agent wants to make. Nothing is written until the administrator approves it. */
export interface Proposal {
  id: string;
  title: string;
  /** Facts that help the administrator notice that the wrong record was picked. */
  context?: string;
  changes: Change[];
  warnings: string[];
}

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
