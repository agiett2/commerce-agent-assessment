   import { BasePlugin, type CallbackContext, createEvent, type LlmRequest, type LlmResponse } from '@google/adk';
import { FinishReason } from '@google/genai';
import { PROMPT_TRUNCATED } from '../../llm/services/ollama-llm.service.js';
import type { Logger } from '../../logger.js';

const STEP_LIMIT_REACHED =
  'Sorry, that was too much for me to finish in one go. Could you split it into smaller requests? For example, ask about one order or product at a time.';

/**
 * Ends a turn that reached the step limit with a clear answer, where ADK would report an unknown
 * error. Also logs both limits, so that an operator can tell when they are set too low.
 */
export class GuardrailsPlugin extends BasePlugin {
  constructor(private readonly logger: Logger) {
    super('guardrails');
  }

  /**
   * Replaces the step-limit error with a reply that asks the administrator to split the request.
   * Other errors pass through.
   */
  override async onModelErrorCallback({
    callbackContext,
    error,
  }: {
    callbackContext: CallbackContext;
    llmRequest: LlmRequest;
    error: Error;
  }): Promise<LlmResponse | undefined> {
    if (error.name !== 'LlmCallsLimitExceededError') return undefined;
    this.logger.warn({ sessionId: callbackContext.sessionId }, 'step limit reached');
    // ADK passes this on as it is, so it has to be a complete event and not just a response.
    return createEvent({
      invocationId: callbackContext.invocationId,
      author: callbackContext.agentName,
      content: { role: 'model', parts: [{ text: STEP_LIMIT_REACHED }] },
    });
  }

  /**
   * Logs a reply cut off by the output token limit, and a prompt that Ollama truncated. Changes
   * nothing.
   */
  override async afterModelCallback({
    callbackContext,
    llmResponse,
  }: {
    callbackContext: CallbackContext;
    llmResponse: LlmResponse;
  }): Promise<LlmResponse | undefined> {
    if (llmResponse.finishReason === FinishReason.MAX_TOKENS) {
      this.logger.warn({ sessionId: callbackContext.sessionId, usage: llmResponse.usageMetadata }, 'output token limit reached');
    }
    if (llmResponse.customMetadata?.[PROMPT_TRUNCATED]) {
      // HistoryPlugin should prevent this. If it happens, its estimate of tokens per character is too low.
      this.logger.error(
        { sessionId: callbackContext.sessionId, usage: llmResponse.usageMetadata },
        'prompt exceeded the context and was truncated by Ollama',
      );
    }
    return undefined;
  }
}
