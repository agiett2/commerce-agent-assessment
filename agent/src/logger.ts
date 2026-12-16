import { isSpanContextValid, trace } from '@opentelemetry/api';
import { pino, type DestinationStream, type Logger } from 'pino';

export type { Logger };

/** Lines written during a turn carry its trace ID, so that a log entry leads to the trace and back. */
export function createLogger(level: string, destination?: DestinationStream): Logger {
  const options = { name: 'store-agent', level, mixin: currentTrace };
  return destination ? pino(options, destination) : pino(options);
}

function currentTrace(): { traceId?: string } {
  const span = trace.getActiveSpan()?.spanContext();
  return span && isSpanContextValid(span) ? { traceId: span.traceId } : {};
}
