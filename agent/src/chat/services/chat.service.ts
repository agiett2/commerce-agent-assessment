import { type BaseSessionService, ContextFilterPlugin, type Event, type LlmAgent, Runner, StreamingMode } from '@google/adk';
import type { Content } from '@google/genai';
import type { Decision } from '../models/contract.model.js';
import { ChatError } from '../models/errors.model.js';
import { assertAwaitingDecision, toDecisionContent } from '../utils/proposals.util.js';

export const APP_NAME = 'store-admin';
/** The store has no authentication, so there is only one administrator. Replace with the real user. */
export const ADMIN_USER_ID = 'admin';

/** Stops a confused model from calling tools forever. */
const MAX_LLM_CALLS_PER_TURN = 8;
const REMEMBERED_TURNS = 12;

export type ChatInput = { type: 'text'; text: string } | { type: 'decision'; decision: Decision };

/** Runs conversation turns. All conversation state is in the session service, so instances are interchangeable. */
export class ChatService {
  private readonly runner: Runner;
  private readonly busySessions = new Set<string>();

  constructor(
    agent: LlmAgent,
    private readonly sessions: BaseSessionService,
    private readonly turnTimeoutMs: number,
  ) {
    this.runner = new Runner({
      appName: APP_NAME,
      agent,
      sessionService: sessions,
      plugins: [new ContextFilterPlugin({ numInvocationsToKeep: REMEMBERED_TURNS })],
    });
  }

  async *runTurn(sessionId: string, input: ChatInput, clientGone: AbortSignal): AsyncGenerator<Event> {
    if (this.busySessions.has(sessionId)) {
      throw new ChatError(409, 'I am still working on your previous message.');
    }
    this.busySessions.add(sessionId);
    try {
      const newMessage = await this.prepare(sessionId, input);
      const timeout = AbortSignal.timeout(this.turnTimeoutMs);
      yield* this.runner.runAsync({
        userId: ADMIN_USER_ID,
        sessionId,
        newMessage,
        runConfig: { streamingMode: StreamingMode.SSE, maxLlmCalls: MAX_LLM_CALLS_PER_TURN },
        // An approved write must run to completion and be recorded even if the browser disconnects.
        abortSignal: input.type === 'decision' ? timeout : AbortSignal.any([timeout, clientGone]),
      });
    } finally {
      this.busySessions.delete(sessionId);
    }
  }

  private async prepare(sessionId: string, input: ChatInput): Promise<Content> {
    const key = { appName: APP_NAME, userId: ADMIN_USER_ID, sessionId };
    if (input.type === 'decision') {
      const session = await this.sessions.getSession(key);
      assertAwaitingDecision(session?.events ?? [], input.decision.proposalId);
      return toDecisionContent(input.decision);
    }
    await this.sessions.getOrCreateSession(key);
    return { role: 'user', parts: [{ text: input.text }] };
  }
}
