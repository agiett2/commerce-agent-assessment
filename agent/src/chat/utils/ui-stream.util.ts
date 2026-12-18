import { type Event, getFunctionCalls } from '@google/adk';
import { FinishReason } from '@google/genai';
import type { InferUIMessageChunk } from 'ai';
import { toolResultsIn } from '../../agent/models/tool-result.model.js';
import { textOf } from '../../content.js';
import type { ChatMessage } from '../models/contract.model.js';
import { proposalsIn } from './proposals.util.js';

type Chunk = InferUIMessageChunk<ChatMessage>;

const NO_ANSWER = 'Sorry, I did not manage to answer that. Could you rephrase it?';

const CUT_OFF =
  'Sorry, I ran out of room before I could finish. Could you narrow it down? For example, ask for pending orders only, or for a single product.';

/** ADK reports failures as events instead of exceptions. */
export class AgentRunError extends Error {
  override name = 'AgentRunError';

  constructor(
    readonly code: string | undefined,
    message: string | undefined,
  ) {
    super(message);
  }
}

/** Translates ADK events into the AI SDK stream that the chat UI understands. */
export async function* toUiStream(events: AsyncIterable<Event>): AsyncGenerator<Chunk> {
  let blockCount = 0;
  let openBlock: string | undefined;
  let hasOutput = false;

  /** Streams text into the open text block, opening a new one first if needed. */
  function* write(delta: string): Generator<Chunk> {
    if (!openBlock) {
      openBlock = `text-${blockCount++}`;
      yield { type: 'text-start', id: openBlock };
    }
    hasOutput = true;
    yield { type: 'text-delta', id: openBlock, delta };
  }

  /** Ends the open text block, if there is one. */
  function* closeBlock(): Generator<Chunk> {
    if (openBlock) yield { type: 'text-end', id: openBlock };
    openBlock = undefined;
  }

  for await (const event of events) {
    if (event.errorCode || event.errorMessage) {
      throw new AgentRunError(event.errorCode, event.errorMessage);
    }

    const text = textOf(event.content?.parts);
    if (event.partial) {
      if (text) yield* write(text);
      continue;
    }

    // A complete event repeats text that was already streamed in partial events.
    if (text && !openBlock) yield* write(text);
    yield* closeBlock();

    // A tool call that arrived complete is still carried out, so only a cut-off answer needs a note.
    if (event.finishReason === FinishReason.MAX_TOKENS && getFunctionCalls(event).length === 0) {
      yield* write(CUT_OFF);
      yield* closeBlock();
    }

    for (const proposal of proposalsIn(event)) {
      hasOutput = true;
      yield { type: 'data-proposal', id: proposal.id, data: proposal };
    }

    const results = toolResultsIn(event.content?.parts);
    if (results.some(({ status }) => status === 'applied' || status === 'failed')) {
      yield { type: 'data-storeChanged', data: {}, transient: true };
    }
    // When one call of several becomes a proposal the turn ends there, so the model never gets to
    // explain the calls that failed.
    if (results.some(({ status }) => status === 'awaiting_confirmation')) {
      for (const result of results) {
        if (result.status === 'error') {
          yield* write(result.message);
          yield* closeBlock();
        }
      }
    }
  }

  yield* closeBlock();
  if (!hasOutput) {
    yield* write(NO_ANSWER);
    yield* closeBlock();
  }
}
