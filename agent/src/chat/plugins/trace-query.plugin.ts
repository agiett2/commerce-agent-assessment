import { BasePlugin, type InvocationContext } from '@google/adk';
import { trace } from '@opentelemetry/api';
import { textOf } from '../../content.js';

/**
 * Records what the administrator typed on the trace of the turn. Only that: replies and tool results
 * stay out of traces, because they contain customer data that was looked up.
 */
export class TraceQueryPlugin extends BasePlugin {
  constructor() {
    super('trace-query');
  }

  /** Adds the administrator's message to the active span as `store.user.query`. */
  override async beforeRunCallback({ invocationContext }: { invocationContext: InvocationContext }): Promise<undefined> {
    const query = textOf(invocationContext.userContent?.parts);
    // Empty when the administrator pressed Confirm or Decline.
    if (query) trace.getActiveSpan()?.setAttribute('store.user.query', query);
  }
}
