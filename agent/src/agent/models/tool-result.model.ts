import type { Part } from '@google/genai';

/** What every tool returns. The model reads it, and `message` is safe to show to the administrator. */
export type ToolResult =
  | { status: 'ok'; data: unknown }
  | { status: 'awaiting_confirmation'; message: string }
  | { status: 'error'; message: string }
  | IDecidedResult;

/** The outcome of a proposal after the administrator answered it. */
export interface IDecidedResult {
  status: 'applied' | 'declined' | 'failed';
  message: string;
}

const DECIDED = new Set(['applied', 'declined', 'failed']);
const STATUSES = new Set(['ok', 'awaiting_confirmation', 'error', ...DECIDED]);

export function isDecided(result: ToolResult): result is IDecidedResult {
  return DECIDED.has(result.status);
}

/** Ignores responses that are not ours, such as ADK's own confirmation handshake. */
export function toolResultsIn(parts: Part[] = []): ToolResult[] {
  return parts.map((part): unknown => part.functionResponse?.response).filter(isToolResult);
}

function isToolResult(value: unknown): value is ToolResult {
  return typeof value === 'object' && value !== null && 'status' in value && STATUSES.has(String(value.status));
}
