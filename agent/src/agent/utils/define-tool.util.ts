import { type Context, FunctionTool } from '@google/adk';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import type { z } from 'zod';
import { RuleViolation } from '../../domain/models/errors.model.js';
import type { Logger } from '../../logger.js';
import { StoreApiError, StoreUnavailableError } from '../../store/services/store-client.service.js';
import type { IChange, IProposal } from '../models/proposal.model.js';
import type { ToolResult } from '../models/tool-result.model.js';

interface IToolDefinition<Schema extends z.ZodObject> {
  name: string;
  description: string;
  parameters: Schema;
}

interface IReadToolDefinition<Schema extends z.ZodObject> extends IToolDefinition<Schema> {
  read: (input: z.infer<Schema>) => Promise<unknown>;
}

/** A fully validated change that has not been made yet. */
export interface IChangePlan {
  title: string;
  context?: string;
  /** Everything `apply` writes, because the administrator approves only what the card shows. */
  changes: IChange[];
  warnings?: string[];
  /** Performs the write and returns a sentence describing what happened. */
  apply: () => Promise<string>;
}

interface IWriteToolDefinition<Schema extends z.ZodObject> extends IToolDefinition<Schema> {
  /** Validates the request against current store data. Must not modify anything. */
  plan: (input: z.infer<Schema>) => Promise<IChangePlan>;
}

export function defineReadTool<Schema extends z.ZodObject>(definition: IReadToolDefinition<Schema>, logger: Logger) {
  return createTool(definition, logger, async (input) => ({ status: 'ok', data: await definition.read(input) }));
}

/**
 * Defines a tool that modifies the store. Every write follows the same path:
 *
 * 1. The model calls the tool. The change is planned, shown to the administrator, and the turn ends.
 * 2. The administrator decides. ADK calls the tool again with the original arguments.
 * 3. The change is planned again from fresh data and applied only if the whole card would still look the same.
 *
 * The model therefore can never write to the store by itself.
 */
export function defineWriteTool<Schema extends z.ZodObject>(definition: IWriteToolDefinition<Schema>, logger: Logger) {
  return createTool(definition, logger, async (input, context, log) => {
    const approvalKey = `proposal:${context.functionCallId}`;
    const decision = context.toolConfirmation;

    if (decision && !decision.confirmed) {
      return { status: 'declined', message: 'Okay, I left everything as it was.' };
    }

    const plan = await definition.plan(input);
    const proposal: Omit<IProposal, 'id'> = {
      title: plan.title,
      context: plan.context,
      changes: plan.changes,
      warnings: plan.warnings ?? [],
    };
    // Covers the whole card: an approval given without seeing a warning must not count.
    const fingerprint = JSON.stringify(proposal);

    if (!decision) {
      context.state.set(approvalKey, fingerprint);
      context.requestConfirmation({ hint: plan.title, payload: proposal });
      context.actions.skipSummarization = true;
      return {
        status: 'awaiting_confirmation',
        message: 'Not applied yet. The administrator must press Confirm on the card shown to them.',
      };
    }

    if (context.state.get(approvalKey) !== fingerprint) {
      throw new RuleViolation(
        'STALE_PROPOSAL',
        'The store data changed after I proposed this, so I did not apply it. Please ask again to see the current values.',
      );
    }

    const message = await plan.apply();
    log.info({ title: plan.title, changes: plan.changes }, 'store change applied');
    return { status: 'applied', message };
  });
}

function createTool<Schema extends z.ZodObject>(
  { name, description, parameters }: IToolDefinition<Schema>,
  logger: Logger,
  run: (input: z.infer<Schema>, context: Context, log: Logger) => Promise<ToolResult>,
) {
  return new FunctionTool({
    name,
    description,
    parameters: parameters as z.ZodObject,
    execute: async (input, context): Promise<ToolResult> => {
      if (!context) throw new Error(`Tool ${name} was called without a context`);
      // The tool call ID is the same when a change is proposed and when it is approved.
      const log = logger.child({ tool: name, sessionId: context.sessionId, toolCallId: context.functionCallId });
      try {
        const result = await run(input as z.infer<Schema>, context, log);
        traceOutcome(result.status);
        return result;
      } catch (error) {
        const wasApproved = context.toolConfirmation?.confirmed === true;
        const status = wasApproved ? 'failed' : 'error';
        traceOutcome(status, error);
        return { status, message: describeError(error, wasApproved, log) };
      }
    },
  });
}

/** Adds what ADK's span for the tool call cannot know: whether the change was proposed, applied or refused. */
function traceOutcome(status: ToolResult['status'], error?: unknown): void {
  const span = trace.getActiveSpan();
  span?.setAttribute('store.tool.status', status);
  if (error === undefined) return;

  const isRefusal = error instanceof RuleViolation || error instanceof StoreApiError;
  span?.setAttribute('store.tool.error', isRefusal ? error.code : error instanceof Error ? error.name : 'UNKNOWN');
  // Refusing an invalid request is normal, so only real failures mark the span as an error.
  if (!isRefusal) span?.setStatus({ code: SpanStatusCode.ERROR });
}

function describeError(error: unknown, wasApproved: boolean, log: Logger): string {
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
