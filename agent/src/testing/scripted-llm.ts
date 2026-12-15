import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk';
import type { Part } from '@google/genai';

/** A model that replies with prepared answers, so that tests cover our logic and not a model's mood. */
export class ScriptedLlm extends BaseLlm {
  readonly requests: LlmRequest[] = [];
  private readonly replies: Part[][] = [];

  constructor() {
    super({ model: 'scripted' });
  }

  willSay(text: string): this {
    this.replies.push([{ text }]);
    return this;
  }

  willCall(...calls: { name: string; args: Record<string, unknown> }[]): this {
    this.replies.push(calls.map((functionCall) => ({ functionCall })));
    return this;
  }

  override async *generateContentAsync(request: LlmRequest, stream?: boolean): AsyncGenerator<LlmResponse, void> {
    this.requests.push({ ...request, contents: structuredClone(request.contents) });
    const parts = this.replies.shift();
    if (!parts) throw new Error('The model was called more often than the test expected');
    if (stream && parts[0]?.text) yield { content: { role: 'model', parts }, partial: true };
    yield { content: { role: 'model', parts } };
  }

  override connect(): Promise<BaseLlmConnection> {
    return Promise.reject(new Error('not supported'));
  }
}
