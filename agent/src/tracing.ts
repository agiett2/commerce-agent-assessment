import { setTimeout as delay } from 'node:timers/promises';
import { diag, DiagLogLevel } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { defaultResource, resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import type { Logger } from './logger.js';

/** Well within the shutdown grace period, which approved changes need more than traces do. */
const FLUSH_TIMEOUT_MS = 3_000;

/**
 * Sends ADK's spans (turns, model calls, tool calls) to an OpenTelemetry collector. ADK creates them
 * in any case, but they go nowhere until a provider is registered.
 *
 * Returns a function that sends what is left. Call it before the process exits. It
 * never fails: losing traces must not affect anything else.
 */
export function startTracing(
  collectorUrl: string,
  logger: Logger,
  flushTimeoutMs = FLUSH_TIMEOUT_MS,
): () => Promise<void> {
  // Without this, spans are lost silently when the collector is down.
  const report = (message: string) => logger.warn({ detail: message }, 'tracing problem');
  const ignore = () => {};
  diag.setLogger(
    { error: report, warn: report, info: ignore, debug: ignore, verbose: ignore },
    { logLevel: DiagLogLevel.WARN, suppressOverrideMessage: true },
  );

  const exporter = new OTLPTraceExporter({ url: `${collectorUrl.replace(/\/$/, '')}/v1/traces` });
  const provider = new NodeTracerProvider({
    resource: defaultResource().merge(resourceFromAttributes({ 'service.name': 'store-agent' })),
    spanProcessors: [new BatchSpanProcessor(exporter)],
  });
  provider.register();

  return async () => {
    const timeout = delay(flushTimeoutMs, undefined, { ref: false }).then(() => {
      throw new Error(`The collector did not answer within ${flushTimeoutMs} ms`);
    });
    try {
      await Promise.race([provider.shutdown(), timeout]);
    } catch (err) {
      logger.warn({ err }, 'could not send the last traces, so some spans may be lost');
    }
  };
}
