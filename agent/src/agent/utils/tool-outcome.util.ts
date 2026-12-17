import { SpanStatusCode, trace } from '@opentelemetry/api';
import { RuleViolation, StoreApiError, StoreUnavailableError } from '../../domain/models/errors.model.js';
import type { Logger } from '../../logger.js';
import type { ToolResult } from '../models/tool-result.model.js';

/** Adds what ADK's span for the tool call cannot know: whether the change was proposed, applied or refused. */
export function traceOutcome(status: ToolResult['status'], error?: unknown): void {
  const span = trace.getActiveSpan();
  span?.setAttribute('store.tool.status', status);
  if (error === undefined) return;

  const isRefusal = error instanceof RuleViolation || error instanceof StoreApiError;
  span?.setAttribute('store.tool.error', isRefusal ? error.code : error instanceof Error ? error.name : 'UNKNOWN');
  // Refusing an invalid request is normal, so only real failures mark the span as an error.
  if (!isRefusal) span?.setStatus({ code: SpanStatusCode.ERROR });
}

/** Explains a failed tool call to the administrator, and logs what an operator should look at. */
export function describeError(error: unknown, wasApproved: boolean, log: Logger): string {
  if (error instanceof RuleViolation) return error.message;
  if (error instanceof StoreApiError) {
    log.warn({ code: error.code, status: error.status }, 'store API rejected request');
    return `The store refused this: ${error.message}.`;
  }
  log.error({ err: error }, 'tool failed');
  if (error instanceof StoreUnavailableError) {
    return wasApproved
      ? 'The store API did not respond, so I cannot tell whether the change was saved. Please check before trying again.'
      : 'The store API is not responding right now. Nothing was changed. Please try again shortly.';
  }
  return 'Something went wrong on my side. Please check the current values before trying again.';
}
