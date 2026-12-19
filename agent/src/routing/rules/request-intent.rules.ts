import type { IMessage } from '../../domain/models/conversation.model.js';

export type Intent = 'change' | 'lookup' | 'other';
export type Complexity = 'simple' | 'complex';

export interface IClassification {
  intent: Intent;
  complexity: Complexity;
  /** Why the request is complex. Empty when it is simple. */
  reasons: string[];
}

const CHANGE =
  /\b(?:cancel|ship|mark|set|change|make|raise|lower|reduce|increase|decrease|drop|cut|take|knock|put|update|move|hold|deliver|complete|confirm|process|rename|describe|edit|discount|bump|refund)\b/i;
const LOOKUP = /^\s*(?:what|which|who|when|where|how|is|are|does|do|did|can|show|list|find|tell|give|look|search|get)\b|\?\s*$/i;

/** ORD-1001 and HP-BLK-001, also typed in lower case when they contain a digit. */
const IDENTIFIER = /\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b|\b[a-z][a-z0-9]*(?:-[a-z0-9]+)+\b/g;

const SIGNALS: [reason: string, pattern: RegExp][] = [
  ['several records', /\b(?:and|all|every|each|both|them|these|those|ones)\b/i],
  ['relative choice', /\b(?:oldest|newest|latest|earliest|first|second|third|last|cheapest|most|least|highest|lowest|previous|next|other)\b/i],
  ['calculation', /%|\b(?:percent|off|by|more|less|cheaper|half|double|twice)\b/i],
  ['correction', /\b(?:actually|instead|meant|wrong|undo|back)\b|^\s*no\b/i],
];

/**
 * Sorts a request before any model sees it, so that requests a small model often gets wrong can go to a
 * stronger one. Rules instead of a model: instant, free and the same every time.
 *
 * A change is simple only when it names its records by ID and states its result plainly, as in "Cancel
 * ORD-1001" or "Set HP-BLK-001 to $279.99". Lookups are always simple: nobody approves a wrong answer.
 */
export function classifyRequest(messages: IMessage[]): IClassification {
  const typed = messages.filter(({ from }) => from === 'administrator');
  const latest = typed.at(-1)?.text ?? '';
  const previous = messages.at(-2);

  // "the white one" answers a question about an earlier request, which it completes.
  const isAnswer = previous?.from === 'assistant' && previous.text.trim().endsWith('?') && intentOf(latest) === 'other';
  const intent = isAnswer ? intentOfAnswer(previous.text, typed.slice(0, -1)) : intentOf(latest);
  if (intent !== 'change') return { intent, complexity: 'simple', reasons: [] };

  const identifiers = new Set((latest.match(IDENTIFIER) ?? []).map((id) => id.toUpperCase()));
  const reasons = [
    ...(isAnswer ? ['answer to a question'] : []),
    ...(identifiers.size === 0 ? ['no order number or SKU'] : []),
    ...(identifiers.size > 1 ? ['several records'] : []),
    ...SIGNALS.filter(([, pattern]) => pattern.test(latest)).map(([reason]) => reason),
  ];
  const unique = [...new Set(reasons)];
  return { intent, complexity: unique.length > 0 ? 'complex' : 'simple', reasons: unique };
}

/**
 * The intent of an answer such as "yes" or "the white one". It is a change when the question offers one
 * ("Would you like me to confirm the order?"), and otherwise that of the last real request: earlier
 * answers like a previous "yes" are skipped, because they carry no intent of their own.
 */
function intentOfAnswer(question: string, earlier: IMessage[]): Intent {
  const lastSentence = question.trim().split(/(?<=[.!?])\s+/).at(-1) ?? '';
  if (CHANGE.test(lastSentence)) return 'change';
  const request = earlier.findLast(({ text }) => intentOf(text) !== 'other');
  return request ? intentOf(request.text) : 'other';
}

/**
 * Whether a message asks for a change, asks for information, or neither. A change word wins over a
 * question.
 */
function intentOf(text: string): Intent {
  if (CHANGE.test(text)) return 'change';
  if (LOOKUP.test(text)) return 'lookup';
  return 'other';
}
