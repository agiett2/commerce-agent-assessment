import type { Event } from '@google/adk';
import type { IDecision } from './contract.model.js';

export type ChatInput = { type: 'text'; text: string } | { type: 'decision'; decision: IDecision };

/** Runs one conversation turn. All that the HTTP layer needs to know about the chat. */
export interface IChatTurnRunner {
  runTurn(sessionId: string, input: ChatInput, clientGone: AbortSignal): AsyncIterable<Event>;
}
