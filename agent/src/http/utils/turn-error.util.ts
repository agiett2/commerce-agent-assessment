import { ChatError } from '../../chat/models/errors.model.js';
import { AgentRunError } from '../../chat/utils/ui-stream.util.js';
import { LLM_UNAVAILABLE } from '../../llm/models/errors.model.js';

const UNEXPECTED = 'Something went wrong. Please try again.';

const MESSAGES = new Map<string | undefined, string>([
  [LLM_UNAVAILABLE, 'The language model is not available. Check that Ollama is running and the model is installed.'],
  [
    'INVOCATION_ABORTED',
    'Sorry, this is taking longer than it should, so I stopped. Could you try again in a moment? A shorter request may help.',
  ],
]);

/** The response has already started when a turn fails, so errors travel inside the stream. */
export function describeTurnError(error: unknown): string {
  if (error instanceof ChatError) return error.message;
  return (error instanceof AgentRunError && MESSAGES.get(error.code)) || UNEXPECTED;
}
