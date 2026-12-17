import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { type BaseLlm, InMemorySessionService } from '@google/adk';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createStoreAgent } from '../agent/store.agent.js';
import { ChatService } from '../chat/services/chat.service.js';
import { deleteIdleSessions } from '../chat/services/session-cleaner.service.js';
import { OllamaLlm } from '../llm/services/ollama-llm.service.js';
import { createLogger } from '../logger.js';
import { FakeStore } from '../testing/fake-store.js';
import { startStub } from '../testing/http-stub.js';
import { ScriptedLlm } from '../testing/scripted-llm.js';
import { createApp } from './app.js';

async function start({
  llm = new ScriptedLlm() as BaseLlm,
  ready = true,
  rateLimitPerMinute = 100,
  sessions = new InMemorySessionService(),
  turnTimeoutMs = 5_000,
} = {}) {
  const logger = createLogger('silent');
  const agent = createStoreAgent({ llm, store: new FakeStore(), logger, maxOutputTokens: 2048 });
  const chat = new ChatService(agent, sessions, { turnTimeoutMs, maxSteps: 8, contextTokens: 8192 }, logger);
  const app = createApp({ chat, readiness: { llm: async () => ready }, rateLimitPerMinute, logger });
  const server = app.listen(0, '127.0.0.1');
  onTestFinished(() => void server.close());
  await once(server, 'listening');
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const post = (url: string, body: unknown) =>
  fetch(`${url}/agent/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const textMessage = (text: string) => ({ id: randomUUID(), message: { parts: [{ type: 'text', text }] } });

describe('agent HTTP API', () => {
  it('streams an answer as server-sent events', async () => {
    const response = await post(await start({ llm: new ScriptedLlm().willSay('Hello') }), textMessage('Hi'));
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(await response.text()).toContain('"delta":"Hello"');
  });

  it('explains that the model is down without leaking details', async () => {
    const llm = new OllamaLlm({ baseUrl: 'http://127.0.0.1:1', model: 'qwen3:8b', think: false, contextTokens: 8192 });
    const body = await (await post(await start({ llm }), textMessage('Hi'))).text();
    expect(body).toContain('Check that Ollama is running');
    expect(body).not.toContain('127.0.0.1');
  });

  it('stops when the model takes too long', async () => {
    const { url: hangingOllama } = await startStub(() => undefined);
    const llm = new OllamaLlm({ baseUrl: hangingOllama, model: 'qwen3:8b', think: false, contextTokens: 8192 });
    const body = await (await post(await start({ llm, turnTimeoutMs: 50 }), textMessage('Hi'))).text();
    expect(body).toContain('taking longer than it should');
  });

  it.each([
    ['no body', {}],
    ['an invalid session id', { ...textMessage('Hi'), id: 'x' }],
    ['an empty message', textMessage('  ')],
    ['an oversized message', textMessage('x'.repeat(4_001))],
    ['an unknown part', { id: randomUUID(), message: { parts: [{ type: 'file' }] } }],
  ])('rejects %s', async (_, body) => {
    expect((await post(await start(), body)).status).toBe(400);
  });

  it('limits the request rate', async () => {
    const url = await start({ llm: new ScriptedLlm().willSay('Hello'), rateLimitPerMinute: 1 });
    await (await post(url, textMessage('Hi'))).text();
    expect((await post(url, textMessage('Hi'))).status).toBe(429);
  });

  it('is healthy but not ready while a dependency is down', async () => {
    const url = await start({ ready: false });
    expect((await fetch(`${url}/agent/health`)).status).toBe(200);
    const ready = await fetch(`${url}/agent/ready`);
    expect([ready.status, await ready.json()]).toEqual([503, { llm: false }]);
  });

  it('deletes idle sessions only', async () => {
    const sessions = new InMemorySessionService();
    const url = await start({ llm: new ScriptedLlm().willSay('Hello'), sessions });
    await (await post(url, textMessage('Hi'))).text();
    expect(await deleteIdleSessions(sessions, 60_000)).toBe(0);
    expect(await deleteIdleSessions(sessions, 60_000, Date.now() + 61_000)).toBe(1);
  });
});
