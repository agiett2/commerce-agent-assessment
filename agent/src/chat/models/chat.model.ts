import type { Event } from '@google/adk';
import type { IDecision } from './contract.model.js';

export type ChatInput = { type: 'text'; text: string } | { type: 'decision'; decision: IDecision };

/** Runs one conversation turn. All that the HTTP layer needs to know about the chat. */
export interface IChatTurnRunner {
  /**
   * Runs one turn for the session and streams ADK's events. `clientGone` aborts it if the browser
   * disconnects.
   */
  runTurn(sessionId: string, input: ChatInput, clientGone: AbortSignal): AsyncIterable<Event>;
}
