import { z } from 'zod';
import type { ChatInput } from '../../chat/services/chat.service.js';

const MAX_MESSAGE_LENGTH = 4_000;

const ChatRequestSchema = z.object({
  id: z.uuid(),
  message: z.object({
    // The UI sends one part per message; anything else is not from our client.
    parts: z.tuple([
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('text'), text: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH) }),
        z.object({
          type: z.literal('data-decision'),
          data: z.object({ proposalId: z.string().min(1).max(200), approved: z.boolean() }),
        }),
      ]),
    ]),
  }),
});

export function parseChatRequest(body: unknown): { sessionId: string; input: ChatInput } {
  const { id, message } = ChatRequestSchema.parse(body);
  const [part] = message.parts;
  return {
    sessionId: id,
    input: part.type === 'text' ? { type: 'text', text: part.text } : { type: 'decision', decision: part.data },
  };
}
