import { type BaseSessionService, ContextFilterPlugin, type Event, type LlmAgent, Runner, StreamingMode } from '@google/adk';
import type { Content } from '@google/genai';
import type { Logger } from '../../logger.js';
import type { ChatInput, IChatTurnRunner } from '../models/chat.model.js';
import { ChatError } from '../models/errors.model.js';
import { GuardrailsPlugin } from '../plugins/guardrails.plugin.js';
import { HistoryPlugin } from '../plugins/history.plugin.js';
import { TraceQueryPlugin } from '../plugins/trace-query.plugin.js';
import { TypedApprovalPlugin } from '../plugins/typed-approval.plugin.js';
import { assertAwaitingDecision, toDecisionContent } from '../utils/proposals.util.js';

export const APP_NAME = 'store-admin';
/** The store has no authentication, so there is only one administrator. Replace with the real user. */
export const ADMIN_USER_ID = 'admin';

const REMEMBERED_TURNS = 12;

export interface IChatLimits {
  turnTimeoutMs: number;
  /** Model calls per turn. Stops a confused model from calling tools forever. */
  maxSteps: number;
  /** The size of the model's context, which the instructions, the conversation and the reply share. */
  contextTokens: number;
}

/** Runs conversation turns. All conversation state is in the session service, so instances are interchangeable. */
export class ChatService implements IChatTurnRunner {
  private readonly runner: Runner;
  private readonly busySessions = new Set<string>();

  constructor(
    agent: LlmAgent,
    private readonly sessions: BaseSessionService,
    private readonly limits: IChatLimits,
    logger: Logger,
  ) {
    this.runner = new Runner({
      appName: APP_NAME,
      agent,
      sessionService: sessions,
      plugins: [
        new ContextFilterPlugin({ numInvocationsToKeep: REMEMBERED_TURNS }),
        new HistoryPlugin(limits.contextTokens),
        new TraceQueryPlugin(),
        new TypedApprovalPlugin(),
        new GuardrailsPlugin(logger),
      ],
    });
  }

  /**
   * Runs one turn and streams its events. Throws a 409 `ChatError` while the session's previous
   * turn is still running. A decision keeps running if the browser disconnects; a typed message
   * stops.
   */
  async *runTurn(sessionId: string, input: ChatInput, clientGone: AbortSignal): AsyncGenerator<Event> {
    if (this.busySessions.has(sessionId)) {
      throw new ChatError(409, 'I am still working on your previous message.');
    }
    this.busySessions.add(sessionId);
    try {
      const newMessage = await this.prepare(sessionId, input);
      const timeout = AbortSignal.timeout(this.limits.turnTimeoutMs);
      yield* this.runner.runAsync({
        userId: ADMIN_USER_ID,
        sessionId,
        newMessage,
        runConfig: {
          streamingMode: StreamingMode.SSE,
          maxLlmCalls: this.limits.maxSteps,
          // Replies and tool results contain customer data. TraceQueryPlugin adds only the question.
          telemetry: { captureMessageContent: 'NO_CONTENT' },
        },
        // An approved write must run to completion and be recorded even if the browser disconnects.
        abortSignal: input.type === 'decision' ? timeout : AbortSignal.any([timeout, clientGone]),
      });
    } finally {
      this.busySessions.delete(sessionId);
    }
  }

  /**
   * The message to send for this input. A decision must answer an open proposal of the session; a
   * typed message creates the session if it is new.
   */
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
