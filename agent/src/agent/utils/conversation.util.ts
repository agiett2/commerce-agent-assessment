import type { Event } from '@google/adk';
import { textOf } from '../../content.js';
import type { IMessage } from '../../domain/models/conversation.model.js';

/** What was said so far, oldest first and including the message being answered. */
export function messagesIn(events: Event[]): IMessage[] {
  return events
    .map((event): IMessage => ({
      from: event.author === 'user' ? 'administrator' : 'assistant',
      text: textOf(event.content?.parts),
    }))
    .filter(({ text }) => text);
}
