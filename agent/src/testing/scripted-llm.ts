import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk';
import { FinishReason, type Part } from '@google/genai';

/** A model that replies with prepared answers, so that tests cover our logic and not a model's mood. */
export class ScriptedLlm extends BaseLlm {
  readonly requests: LlmRequest[] = [];
  private readonly replies: LlmResponse[] = [];

  constructor() {
    super({ model: 'scripted' });
  }

  /** Queues a text reply. */
  willSay(text: string): this {
    return this.willReply([{ text }]);
  }

  /** An answer that reached the output token limit. */
  willBeCutOff(text: string): this {
    return this.willReply([{ text }], FinishReason.MAX_TOKENS);
  }

  /** Queues a reply that calls these tools. */
  willCall(...calls: { name: string; args: Record<string, unknown> }[]): this {
    return this.willReply(calls.map((functionCall) => ({ functionCall })));
  }

  /** Queues a reply with these parts and finish reason. */
  private willReply(parts: Part[], finishReason = FinishReason.STOP): this {
    this.replies.push({ content: { role: 'model', parts }, finishReason });
    return this;
  }

  /**
   * Records the request and yields the next queued reply, streamed first as partial text when
   * asked. Throws when no reply is left.
   */
  override async *generateContentAsync(request: LlmRequest, stream?: boolean): AsyncGenerator<LlmResponse, void> {
    this.requests.push({ ...request, contents: structuredClone(request.contents) });
    const reply = this.replies.shift();
    if (!reply) throw new Error('The model was called more often than the test expected');
    if (stream && reply.content?.parts?.[0]?.text) yield { content: reply.content, partial: true };
    yield reply;
  }

  /** Not supported. */
  override connect(): Promise<BaseLlmConnection> {
    return Promise.reject(new Error('not supported'));
  }
}
