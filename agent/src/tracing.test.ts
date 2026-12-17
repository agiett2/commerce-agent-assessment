import { InMemorySessionService } from '@google/adk';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { InMemorySpanExporter, NodeTracerProvider, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStoreAgent } from './agent/store.agent.js';
import type { IProposal } from './agent/models/proposal.model.js';
import type { ChatInput } from './chat/models/chat.model.js';
import { ChatService } from './chat/services/chat.service.js';
import { toUiStream } from './chat/utils/ui-stream.util.js';
import { createLogger } from './logger.js';
import { StoreUnavailableError } from './domain/models/errors.model.js';
import { FakeStore } from './testing/fake-store.js';
import { startStub } from './testing/http-stub.js';
import { ScriptedLlm } from './testing/scripted-llm.js';
import { startTracing } from './tracing.js';

describe('the trace of a turn', () => {
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
  let llm: ScriptedLlm;
  let store: FakeStore;
  let chat: ChatService;
  let logLines: Record<string, unknown>[];

  beforeAll(() => provider.register());
  afterAll(async () => {
    trace.disable();
    await provider.shutdown();
  });

  beforeEach(() => {
    exporter.reset();
    llm = new ScriptedLlm();
    store = new FakeStore();
    logLines = [];
    const logger = createLogger('info', { write: (line) => void logLines.push(JSON.parse(line)) });
    const agent = createStoreAgent({ llm, store, logger, maxOutputTokens: 500 });
    chat = new ChatService(agent, new InMemorySessionService(), { turnTimeoutMs: 5_000, maxSteps: 3, contextTokens: 8192 }, logger);
  });

  async function turn(input: ChatInput): Promise<IProposal | undefined> {
    let proposal: IProposal | undefined;
    for await (const chunk of toUiStream(chat.runTurn('session-1', input, new AbortController().signal))) {
      if (chunk.type === 'data-proposal') proposal = chunk.data;
    }
    return proposal;
  }
  const say = (text: string) => turn({ type: 'text', text });
  const decide = (proposal: IProposal | undefined, approved: boolean) =>
    turn({ type: 'decision', decision: { proposalId: proposal!.id, approved } });
  const toolSpans = () => exporter.getFinishedSpans().filter(({ name }) => name.startsWith('execute_tool'));
  const cancel = (orderNumber: string) => ({ name: 'update_order_status', args: { orderNumber, status: 'cancelled' } });

  it('links a proposal, its approval and the log entry', async () => {
    llm.willCall(cancel('ORD-1001'));
    await decide(await say('Cancel ORD-1001'), true);

    const [proposed, applied] = toolSpans();
    expect(proposed?.attributes['store.tool.status']).toBe('awaiting_confirmation');
    expect(applied?.attributes['store.tool.status']).toBe('applied');
    expect(applied?.attributes['gen_ai.tool.call.id']).toBe(proposed?.attributes['gen_ai.tool.call.id']);
    expect(logLines.find(({ msg }) => msg === 'store change applied')).toMatchObject({
      sessionId: 'session-1',
      toolCallId: applied?.attributes['gen_ai.tool.call.id'],
      traceId: applied?.spanContext().traceId,
    });
  });

  it('tells declined, outdated and refused changes apart, none of which are failures', async () => {
    llm.willCall(cancel('ORD-1001'));
    await decide(await say('Cancel ORD-1001'), false);
    llm.willCall(cancel('ORD-1001'));
    const proposal = await say('Cancel it after all');
    store.orders[0]!.status = 'shipped';
    await decide(proposal, true);
    llm.willCall(cancel('ORD-9999')).willSay('Not found');
    await say('Cancel ORD-9999');

    const outcomes = toolSpans().map(({ attributes }) => [attributes['store.tool.status'], attributes['store.tool.error']]);
    expect(outcomes).toEqual([
      ['awaiting_confirmation', undefined],
      ['declined', undefined],
      ['awaiting_confirmation', undefined],
      ['failed', 'STALE_PROPOSAL'],
      ['error', 'ORDER_NOT_FOUND'],
    ]);
    expect(toolSpans().every(({ status }) => status.code !== SpanStatusCode.ERROR)).toBe(true);
  });

  it('marks the tool call as an error when the store is down', async () => {
    llm.willCall(cancel('ORD-1001'));
    const proposal = await say('Cancel ORD-1001');
    store.failNextWriteWith = new StoreUnavailableError('timeout');
    await decide(proposal, true);
    expect(toolSpans().at(-1)?.status.code).toBe(SpanStatusCode.ERROR);
    expect(toolSpans().at(-1)?.attributes['store.tool.error']).toBe('StoreUnavailableError');
  });

  it('records what the administrator typed on the top span of that turn', async () => {
    llm.willCall(cancel('ORD-1001'));
    const proposal = await say('Cancel ORD-1001');
    await decide(proposal, true);

    const top = exporter.getFinishedSpans().filter(({ parentSpanContext }) => !parentSpanContext);
    expect(top.map(({ attributes }) => attributes['store.user.query'])).toEqual(['Cancel ORD-1001', undefined]);
  });

  it('contains no replies or looked-up customer data, even when the environment asks for them', async () => {
    vi.stubEnv('OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT', 'SPAN_AND_EVENT');
    try {
      llm.willCall({ name: 'get_order', args: { orderNumber: 'ORD-1001' } }).willSay('It belongs to jane@example.com');
      await say('Who placed ORD-1001?');
    } finally {
      vi.unstubAllEnvs();
    }
    const spans = exporter.getFinishedSpans();
    const recorded = JSON.stringify(spans.map(({ attributes, events, status }) => ({ attributes, events, status })));
    expect(recorded).toContain('get_order');
    expect(recorded).not.toContain('jane@example.com');
  });
});

describe('startTracing', () => {
  it('sends remaining spans to the collector when stopped', async () => {
    const { url, requests } = await startStub((response) => response.end('{}'));
    const stop = startTracing(`${url}/`, createLogger('silent'));
    trace.getTracer('test').startSpan('a turn').end();
    await stop();
    trace.disable();

    expect(requests.map((request) => request.url)).toEqual(['/v1/traces']);
    expect(JSON.stringify(requests[0]?.body)).toContain('"a turn"');
    expect(JSON.stringify(requests[0]?.body)).toContain('"store-agent"');
  });

  it('logs lost spans and does not hold up the shutdown when the collector is down', async () => {
    const lines: string[] = [];
    const logger = createLogger('info', { write: (line) => void lines.push(line) });
    const stop = startTracing('http://127.0.0.1:1', logger, 50);
    trace.getTracer('test').startSpan('a turn').end();
    await stop();
    trace.disable();

    expect(lines.join()).toContain('spans may be lost');
  });
});
