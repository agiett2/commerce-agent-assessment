import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk';
import { type Content, FinishReason, type Part, type Tool } from '@google/genai';
import { trace } from '@opentelemetry/api';
import { textOf } from '../../content.js';
import { LLM_UNAVAILABLE } from '../models/errors.model.js';
import type { IOllamaChunk, IOllamaModelInfo } from '../models/ollama.model.js';
import { toOllamaMessages, toOllamaTool } from '../utils/ollama-protocol.util.js';

/**
 * Fewer tokens than this per character sent means Ollama dropped part of the prompt. It does so silently
 * when a prompt exceeds the context: it keeps the instructions and the last message, and the model
 * answers without the rest. Real prompts have about one token per three characters, so this leaves a
 * wide margin against false alarms.
 */
const MIN_TOKENS_PER_CHARACTER = 1 / 8;

/** Set on a response whose prompt was cut short. */
export const PROMPT_TRUNCATED = 'promptTruncated';

/** Ollama could not be reached or failed. Reported to ADK as an `LLM_UNAVAILABLE` response. */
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

  /**
   * Sends the request to Ollama and yields the replies. When Ollama is unavailable it yields an
   * `LLM_UNAVAILABLE` error response instead of throwing.
   */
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

  /**
   * Streams Ollama's reply as partial text when `stream` is set, then yields the complete reply
   * with its tool calls, finish reason, token usage, and whether the prompt was truncated.
   */
  private async *generate(request: LlmRequest, stream: boolean, signal?: AbortSignal): AsyncGenerator<LlmResponse> {
    // ADK assumes that every model it does not know is Gemini.
    trace.getActiveSpan()?.setAttribute('gen_ai.provider.name', 'ollama');
    let text = '';
    const toolCalls: Part[] = [];
    let last: IOllamaChunk = {};
    const { body, sentCharacters } = this.requestBody(request);

    for await (const chunk of this.chat(body, signal)) {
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

    const isTruncated = (last.prompt_eval_count ?? Infinity) < sentCharacters * MIN_TOKENS_PER_CHARACTER;
    trace.getActiveSpan()?.setAttribute('store.prompt.truncated', isTruncated);

    // ADK stores this complete response in the session; the partial ones are display only.
    // It also drops responses without parts, which would hide that the model ran out of tokens.
    yield {
      content: { role: 'model', parts: [...(text || toolCalls.length === 0 ? [{ text }] : []), ...toolCalls] },
      finishReason: last.done_reason === 'length' ? FinishReason.MAX_TOKENS : FinishReason.STOP,
      usageMetadata: {
        promptTokenCount: last.prompt_eval_count,
        candidatesTokenCount: last.eval_count,
      },
      ...(isTruncated && { customMetadata: { [PROMPT_TRUNCATED]: true } }),
    };
  }

  /** Not supported: Ollama has no live connections. */
  override connect(): Promise<BaseLlmConnection> {
    return Promise.reject(new Error('Live connections are not supported by Ollama'));
  }

  /** True when the server is up, has the configured model, and the model supports the configured context. */
  async isReady(): Promise<boolean> {
    return (await this.problem()) === undefined;
  }

  /** Why the model cannot be used, or undefined when it can. */
  async problem(): Promise<string | undefined> {
    try {
      const response = await fetch(`${this.baseUrl}/api/show`, {
        method: 'POST',
        body: JSON.stringify({ model: this.model }),
        signal: AbortSignal.timeout(3_000),
      });
      if (response.status === 404) return `Ollama does not have ${this.model}`;
      if (!response.ok) return `Ollama returned ${response.status}`;
      const { model_info: info = {} } = (await response.json()) as IOllamaModelInfo;
      const supported = Object.entries(info).find(([key]) => key.endsWith('.context_length'))?.[1];
      // Ollama would quietly use less, and the history would be shortened too little.
      if (typeof supported === 'number' && this.options.contextTokens > supported) {
        return `${this.model} supports at most ${supported} context tokens, not ${this.options.contextTokens}`;
      }
      return undefined;
    } catch {
      return `Cannot reach Ollama at ${this.baseUrl}`;
    }
  }

  /**
   * Builds the Ollama chat request from ADK's request, and counts the characters sent to detect
   * truncation later.
   */
  private requestBody({ contents, config }: LlmRequest) {
    const system = systemText(config?.systemInstruction);
    const tools = (config?.tools ?? []).flatMap((tool) => (tool as Tool).functionDeclarations ?? []);
    const messages = [...(system ? [{ role: 'system', content: system }] : []), ...toOllamaMessages(contents)];
    const ollamaTools = tools.map(toOllamaTool);
    const body = {
      model: this.model,
      messages,
      tools: ollamaTools,
      stream: true,
      think: this.options.think,
      options: {
        temperature: config?.temperature,
        num_ctx: this.options.contextTokens,
        num_predict: config?.maxOutputTokens,
      },
    };
    return { body, sentCharacters: JSON.stringify([messages, ollamaTools]).length };
  }

  /**
   * Posts to Ollama's chat endpoint and yields the streamed chunks. Throws `LlmUnavailableError` if
   * Ollama cannot be reached or refuses.
   */
  private async *chat(body: object, signal?: AbortSignal): AsyncGenerator<IOllamaChunk> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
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

/** Parses a stream of JSON lines, one object per line, as they arrive. */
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
