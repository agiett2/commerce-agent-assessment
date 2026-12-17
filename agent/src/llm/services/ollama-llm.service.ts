import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk';
import { type Content, FinishReason, type Part, type Tool } from '@google/genai';
import { trace } from '@opentelemetry/api';
import { textOf } from '../../content.js';
import type { IOllamaChunk } from '../models/ollama.model.js';
import { toOllamaMessages, toOllamaTool } from '../utils/ollama-protocol.util.js';

/** Reported as `errorCode` on the response: ADK reduces thrown errors to their message. */
export const LLM_UNAVAILABLE = 'LLM_UNAVAILABLE';

class LlmUnavailableError extends Error {
  override name = 'LlmUnavailableError';
}

export interface IOllamaLlmOptions {
  baseUrl: string;
  model: string;
  think: boolean;
  contextTokens: number;
}

/** Lets ADK agents run on a local Ollama model. ADK for TypeScript only ships Gemini adapters. */
export class OllamaLlm extends BaseLlm {
  private readonly baseUrl: string;

  constructor(private readonly options: IOllamaLlmOptions) {
    super({ model: options.model });
    this.baseUrl = options.baseUrl.replace(/\/$/, '');
  }

  override async *generateContentAsync(
    request: LlmRequest,
    stream = false,
    signal?: AbortSignal,
  ): AsyncGenerator<LlmResponse, void> {
    try {
      yield* this.generate(request, stream, signal);
    } catch (error) {
      if (!(error instanceof LlmUnavailableError)) throw error;
      yield { errorCode: LLM_UNAVAILABLE, errorMessage: error.message };
    }
  }

  private async *generate(request: LlmRequest, stream: boolean, signal?: AbortSignal): AsyncGenerator<LlmResponse> {
    // ADK assumes that every model it does not know is Gemini.
    trace.getActiveSpan()?.setAttribute('gen_ai.provider.name', 'ollama');
    let text = '';
    const toolCalls: Part[] = [];
    let last: IOllamaChunk = {};

    for await (const chunk of this.chat(request, signal)) {
      if (chunk.error) throw new LlmUnavailableError(`Ollama failed: ${chunk.error}`);
      const delta = chunk.message?.content ?? '';
      text += delta;
      for (const { function: call } of chunk.message?.tool_calls ?? []) {
        toolCalls.push({ functionCall: { name: call.name, args: call.arguments } });
      }
      if (stream && delta) {
        yield { content: { role: 'model', parts: [{ text: delta }] }, partial: true };
      }
      last = chunk;
    }

    if (!last.done) throw new LlmUnavailableError('Ollama closed the stream before finishing');

    // ADK stores this complete response in the session; the partial ones are display only.
    // It also drops responses without parts, which would hide that the model ran out of tokens.
    yield {
      content: { role: 'model', parts: [...(text || toolCalls.length === 0 ? [{ text }] : []), ...toolCalls] },
      finishReason: last.done_reason === 'length' ? FinishReason.MAX_TOKENS : FinishReason.STOP,
      usageMetadata: {
        promptTokenCount: last.prompt_eval_count,
        candidatesTokenCount: last.eval_count,
      },
    };
  }

  override connect(): Promise<BaseLlmConnection> {
    return Promise.reject(new Error('Live connections are not supported by Ollama'));
  }

  /** True when the server is up and has the configured model. */
  async isReady(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(3_000) });
      const { models } = (await response.json()) as { models: { name: string }[] };
      return models.some(({ name }) => name === this.model || name === `${this.model}:latest`);
    } catch {
      return false;
    }
  }

  private async *chat({ contents, config }: LlmRequest, signal?: AbortSignal): AsyncGenerator<IOllamaChunk> {
    const system = systemText(config?.systemInstruction);
    const tools = (config?.tools ?? []).flatMap((tool) => (tool as Tool).functionDeclarations ?? []);

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          messages: [...(system ? [{ role: 'system', content: system }] : []), ...toOllamaMessages(contents)],
          tools: tools.map(toOllamaTool),
          stream: true,
          think: this.options.think,
          options: {
            temperature: config?.temperature,
            num_ctx: this.options.contextTokens,
            num_predict: config?.maxOutputTokens,
          },
        }),
        signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new LlmUnavailableError(`Cannot reach Ollama at ${this.baseUrl}`, { cause: error });
    }

    if (!response.ok || !response.body) {
      throw new LlmUnavailableError(`Ollama returned ${response.status}: ${await response.text()}`);
    }
    yield* parseJsonLines(response.body);
  }
}

async function* parseJsonLines(body: ReadableStream<Uint8Array>): AsyncGenerator<IOllamaChunk> {
  let buffer = '';
  for await (const text of body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>)) {
    buffer += text;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line) as IOllamaChunk;
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer) as IOllamaChunk;
}

/** ADK assembles the system instruction as a string, but the type allows structured content. */
function systemText(instruction: unknown): string {
  if (typeof instruction === 'string') return instruction;
  return textOf((instruction as Content | undefined)?.parts);
}
