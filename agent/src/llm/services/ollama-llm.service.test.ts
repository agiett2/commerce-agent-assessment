import type { LlmRequest, LlmResponse } from '@google/adk';
import { Type } from '@google/genai';
import { describe, expect, it } from 'vitest';
import { startStub } from '../../testing/http-stub.js';
import { LLM_UNAVAILABLE } from '../models/errors.model.js';
import { OllamaLlm } from './ollama-llm.service.js';

const request: LlmRequest = {
  contents: [
    { role: 'user', parts: [{ text: 'Where is 1001?' }] },
    { role: 'model', parts: [{ functionCall: { name: 'get_order', args: { orderNumber: '1001' } } }] },
    { role: 'user', parts: [{ functionResponse: { name: 'get_order', response: { status: 'ok' } } }] },
  ],
  config: {
    systemInstruction: 'Be helpful',
    temperature: 0.1,
    maxOutputTokens: 500,
    tools: [
      {
        functionDeclarations: [
          {
            name: 'get_order',
            description: 'Look up',
            parameters: {
              type: Type.OBJECT,
              properties: { orderNumber: { type: Type.STRING, description: 'No.' } },
              required: ['orderNumber'],
            },
          },
        ],
      },
    ],
  },
  liveConnectConfig: {},
  toolsDict: {},
};

const createLlm = (baseUrl: string) => new OllamaLlm({ baseUrl, model: 'qwen3:8b', think: false, contextTokens: 8192 });

async function collect(llm: OllamaLlm, stream: boolean): Promise<LlmResponse[]> {
  const responses: LlmResponse[] = [];
  for await (const response of llm.generateContentAsync(request, stream)) responses.push(response);
  return responses;
}

describe('OllamaLlm', () => {
  it('translates the request to the Ollama format', async () => {
    const { url, requests } = await startStub((res) => res.end('{"message":{"content":"Hi"},"done":true}\n'));
    await collect(createLlm(url), false);

    expect(requests[0]).toMatchObject({
      url: '/api/chat',
      body: {
        model: 'qwen3:8b',
        think: false,
        options: { temperature: 0.1, num_ctx: 8192, num_predict: 500 },
        messages: [
          { role: 'system', content: 'Be helpful' },
          { role: 'user', content: 'Where is 1001?' },
          { role: 'assistant', tool_calls: [{ function: { name: 'get_order', arguments: { orderNumber: '1001' } } }] },
          { role: 'tool', tool_name: 'get_order', content: '{"status":"ok"}' },
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'get_order',
              parameters: {
                type: 'object',
                properties: { orderNumber: { type: 'string', description: 'No.' } },
                required: ['orderNumber'],
              },
            },
          },
        ],
      },
    });
  });

  it('streams text, then repeats it complete together with tool calls', async () => {
    const { url } = await startStub((res) => {
      // Split in the middle of a line, as the network may do.
      res.write('{"message":{"content":"Hel"}}\n{"message":{"con');
      setTimeout(() => {
        res.write('tent":"lo"}}\n{"message":{"content":"","tool_calls":[{"function":{"name":"f","arguments":{"a":1}}}]}}\n');
        res.end('{"done":true,"done_reason":"stop","prompt_eval_count":5,"eval_count":2}');
      }, 10);
    });
    const responses = await collect(createLlm(url), true);

    expect(responses.slice(0, 2).map((r) => [r.partial, r.content?.parts?.[0]?.text])).toEqual([
      [true, 'Hel'],
      [true, 'lo'],
    ]);
    expect(responses[2]?.content?.parts).toEqual([{ text: 'Hello' }, { functionCall: { name: 'f', args: { a: 1 } } }]);
    expect(responses[2]?.usageMetadata).toMatchObject({ promptTokenCount: 5, candidatesTokenCount: 2 });
  });

  it('reports that the token limit was reached, even without any visible text', async () => {
    const { url } = await startStub((res) => res.end('{"message":{"content":""},"done":true,"done_reason":"length"}\n'));
    const [response] = await collect(createLlm(url), true);
    expect(response).toMatchObject({ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '' }] } });
  });

  it.each([
    ['an HTTP error', 404, '{"error":"model not found"}'],
    ['an error inside the stream', 200, '{"error":"out of memory"}\n'],
    ['a stream that ends early', 200, '{"message":{"content":"Hel"}}\n'],
  ])('reports %s as unavailable', async (_, status, body) => {
    const { url } = await startStub((res) => res.writeHead(status).end(body));
    expect((await collect(createLlm(url), false)).at(-1)?.errorCode).toBe(LLM_UNAVAILABLE);
  });

  it('is ready only when the configured model is installed', async () => {
    const { url } = await startStub((res) => res.end('{"models":[{"name":"qwen3:4b"}]}'));
    expect(await createLlm(url).isReady()).toBe(false);
    const { url: other } = await startStub((res) => res.end('{"models":[{"name":"qwen3:8b"}]}'));
    expect(await createLlm(other).isReady()).toBe(true);
  });
});
