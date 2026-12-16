import type { Event } from '@google/adk';
import type { Content } from '@google/genai';
import { textOf } from '../../llm/utils/ollama-protocol.util.js';
import { openProposalsIn } from './proposals.util.js';

const APPROVAL =
  /^(?:(?:yes|yep|yeah|yup|y|ok|okay|sure|please|confirm|confirmed|approve|approved|proceed|go ahead|go for it|do it|apply it|confirm it|approve it|sounds good|looks good|and)(?: |$))+$/;

/** True when the whole message is an approval. "Yes, but make it $50" is a new request. */
export function isApproval(text: string): boolean {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}$]+/gu, ' ')
    .trim();
  return APPROVAL.test(words);
}

/**
 * Only the Confirm button applies a change. Left to the model, a typed "yes" sometimes got the reply
 * that the change was made, so this answers it with a fixed message instead.
 *
 * Returns undefined when the model should answer, which includes a "yes" to a question it asked after
 * the proposal: only proposals made since the last real request count.
 */
export function remindToConfirm(events: Event[]): Content | undefined {
  const userTexts = events.map((event) => (event.author === 'user' ? textOf(event.content?.parts) : ''));
  if (!isApproval(userTexts.findLast((text) => text) ?? '')) return undefined;

  const lastRequest = userTexts.findLastIndex((text) => text && !isApproval(text));
  const open = openProposalsIn(events.slice(lastRequest + 1));
  if (open.length === 0) return undefined;

  const text =
    open.length === 1
      ? 'Nothing has changed yet. Please press Confirm on the card to apply it.'
      : 'Nothing has changed yet. Please press Confirm on each card you want to apply.';
  return { role: 'model', parts: [{ text }] };
}
