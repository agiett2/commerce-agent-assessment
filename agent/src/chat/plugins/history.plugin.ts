import { BasePlugin, type LlmRequest } from '@google/adk';
import type { Content, Part } from '@google/genai';

/** Turns that the model sees in full, including the current one. */
const DETAILED_TURNS = 2;
const MAX_OLD_LENGTH = 600;
const SHORTENED_REPLY_LENGTH = 200;
const REMOVED_RESULT = {
  status: 'expired',
  message: 'Outdated and removed. You no longer know this data. Call the tool again before you answer anything about it.',
};

/** Deliberately low, because lists of SKUs, dates and prices need more tokens than prose. */
const CHARACTERS_PER_TOKEN = 2.5;
/** The instructions and tool descriptions are prose. */
const CHARACTERS_PER_PROMPT_TOKEN = 4;

/**
 * Keeps the conversation within the model's context. Ollama silently drops the middle of a prompt
 * that is too long, keeping only the instructions and the last message, and the model then makes up
 * what it no longer sees.
 *
 * Long results and replies of older turns are always shortened, so that "show the orders again" leads
 * to a new lookup instead of a copy of old data. If there is still no room, the previous turn is
 * shortened too, and then whole turns are dropped, oldest first.
 * The session itself keeps everything.
 */
export class HistoryPlugin extends BasePlugin {
  constructor(private readonly contextTokens: number) {
    super('history');
  }

  /**
   * Shortens the conversation in each request to the room left after the instructions, tools and
   * reply.
   */
  override async beforeModelCallback({ llmRequest }: { llmRequest: LlmRequest }): Promise<undefined> {
    const { systemInstruction, tools, maxOutputTokens = 0 } = llmRequest.config ?? {};
    const available = this.contextTokens - maxOutputTokens - tokensIn([systemInstruction, tools], CHARACTERS_PER_PROMPT_TOKEN);
    llmRequest.contents = fitHistory(llmRequest.contents, available);
  }
}

/**
 * Fits the conversation into `maxTokens`, as described on {@link HistoryPlugin}. The latest turn is
 * always kept in full.
 */
export function fitHistory(contents: Content[], maxTokens: number): Content[] {
  const turns = splitIntoTurns(contents);
  for (let index = 0; index < turns.length - 1; index++) {
    const isOld = index < turns.length - DETAILED_TURNS;
    if (isOld || tokensIn(turns) > maxTokens) turns[index] = shorten(turns[index]!);
  }
  while (turns.length > 1 && tokensIn(turns) > maxTokens) turns.shift();
  return turns.flat();
}

/** A turn starts with something the administrator typed, so calls are never separated from their results. */
function splitIntoTurns(contents: Content[]): Content[][] {
  const turns: Content[][] = [];
  for (const content of contents) {
    const isTyped = content.role === 'user' && !content.parts?.some((part) => part.functionResponse);
    if (isTyped || turns.length === 0) turns.push([]);
    turns.at(-1)!.push(content);
  }
  return turns;
}

/** Copies, because the contents belong to the stored session. */
function shorten(turn: Content[]): Content[] {
  return turn.map((content) => ({
    ...content,
    parts: content.parts?.map((part) => withoutLongResult(content.role === 'model' ? withoutLongReply(part) : part)),
  }));
}

/** Cuts a long model reply down to its first 200 characters. */
function withoutLongReply(part: Part): Part {
  if (!part.text || part.text.length <= MAX_OLD_LENGTH) return part;
  return { ...part, text: `${part.text.slice(0, SHORTENED_REPLY_LENGTH)}...` };
}

/** Replaces a long tool result with a note telling the model to call the tool again. */
function withoutLongResult(part: Part): Part {
  const { functionResponse } = part;
  if (!functionResponse || JSON.stringify(functionResponse.response ?? {}).length <= MAX_OLD_LENGTH) return part;
  return { ...part, functionResponse: { ...functionResponse, response: REMOVED_RESULT } };
}

/** A rough token count, estimated from the length of the value as JSON. */
function tokensIn(value: unknown, charactersPerToken = CHARACTERS_PER_TOKEN): number {
  return Math.ceil(JSON.stringify(value).length / charactersPerToken);
}
