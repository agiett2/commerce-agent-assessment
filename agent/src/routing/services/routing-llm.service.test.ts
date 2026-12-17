import { BaseLlm, type BaseLlmConnection, type LlmResponse, type LlmRequest } from '@google/adk';
import { describe, expect, it } from 'vitest';
import { LLM_UNAVAILABLE } from '../../llm/models/errors.model.js';
import { createLogger } from '../../logger.js';
import { type IRoutableLlm, RoutingLlm } from './routing-llm.service.js';

/** Answers with its own name, so that a test can tell which model answered. */
class FakeModel extends BaseLlm implements IRoutableLlm {
  isInstalled = true;
  failsWith?: string;

  isReady = async () => this.isInstalled;
  problem = async () => (this.isInstalled ? undefined : 'not installed');

  override async *generateContentAsync(): AsyncGenerator<LlmResponse, void> {
    yield this.failsWith
      ? { errorCode: LLM_UNAVAILABLE, errorMessage: this.failsWith }
      : { content: { role: 'model', parts: [{ text: `Answer from ${this.model}` }] } };
  }

  override connect(): Promise<BaseLlmConnection> {
    return Promise.reject(new Error('not supported'));
  }
}

const request = (...texts: string[]): LlmRequest => ({
  contents: texts.map((text, index) => ({ role: index % 2 === 0 ? 'user' : 'model', parts: [{ text }] })),
  liveConnectConfig: {},
  toolsDict: {},
});

describe('RoutingLlm', () => {
  function setUp() {
    const regular = new FakeModel({ model: 'qwen3:8b' });
    const strong = new FakeModel({ model: 'qwen3:30b' });
    const router = new RoutingLlm(regular, strong, createLogger('silent'));
    const answer = async (llmRequest: LlmRequest) => {
      const responses: LlmResponse[] = [];
      for await (const response of router.generateContentAsync(llmRequest)) responses.push(response);
      return responses.map(({ content, errorCode }) => errorCode ?? content?.parts?.[0]?.text).join(' ');
    };
    return { regular, strong, router, answer };
  }

  it('sends complex changes to the stronger model', async () => {
    const { router, answer } = setUp();
    expect(await answer(request('Cancel the oldest pending order'))).toBe('Answer from qwen3:30b');
    expect(router.lastRoute).toMatchObject({ model: 'qwen3:30b', intent: 'change', reasons: expect.arrayContaining(['relative choice']) });
  });

  it.each(['Cancel ORD-1001', 'Which pending order is the oldest?'])('keeps "%s" on the regular model', async (text) => {
    const { answer } = setUp();
    expect(await answer(request(text))).toBe('Answer from qwen3:8b');
  });

  it('routes a follow-up by the conversation, not only by its words', async () => {
    const { answer } = setUp();
    expect(await answer(request('Make the headphones $250', 'Which color?', 'the white one'))).toBe('Answer from qwen3:30b');
  });

  it('uses the regular model when the stronger one is not installed', async () => {
    const { strong, answer } = setUp();
    strong.isInstalled = false;
    expect(await answer(request('Cancel the oldest pending order'))).toBe('Answer from qwen3:8b');
  });

  it('uses the regular model when the stronger one fails, and stops trying it for a while', async () => {
    const { strong, answer } = setUp();
    strong.failsWith = 'out of memory';
    expect(await answer(request('Cancel the oldest pending order'))).toBe('Answer from qwen3:8b');
    strong.failsWith = undefined;
    expect(await answer(request('Cancel the newest pending order'))).toBe('Answer from qwen3:8b');
  });

  it('is ready when the regular model is, with or without the stronger one', async () => {
    const { regular, strong, router } = setUp();
    strong.isInstalled = false;
    expect(await router.isReady()).toBe(true);
    regular.isInstalled = false;
    expect(await router.isReady()).toBe(false);
  });
});
