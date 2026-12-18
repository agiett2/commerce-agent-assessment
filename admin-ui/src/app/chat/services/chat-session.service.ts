import { inject, Service, signal } from '@angular/core';
import type { ChatMessage, IProposal } from '@agent/contract';
import { Chat } from '@ai-sdk/angular';
import { DefaultChatTransport } from 'ai';
import { StoreService } from '../../store/services/store.service';

/** Owns the current conversation. The agent keeps the history, so only the newest message is sent. */
@Service()
export class ChatSession {
  private readonly _store = inject(StoreService);
  private readonly _chat = signal(this._createChat());

  /** The messages of the current conversation, including those still streaming. */
  readonly messages = () => this._chat().messages;
  /** The error of the last request, if it failed. */
  readonly error = () => this._chat().error;
  /** Whether a message was sent and its reply has not finished. */
  readonly isBusy = () => ['submitted', 'streaming'].includes(this._chat().status);

  /** Sends a typed message to the assistant. */
  send(text: string): void {
    void this._chat().sendMessage({ text });
  }

  /** Sends the administrator's Confirm or Decline on a proposal card. */
  decide(proposal: IProposal, approved: boolean): void {
    void this._chat().sendMessage({
      role: 'user',
      parts: [{ type: 'data-decision', data: { proposalId: proposal.id, approved } }],
    });
  }

  /** The administrator's answer to a proposal, or undefined while it is still open. */
  decisionOn(proposalId: string): boolean | undefined {
    for (const message of this.messages()) {
      for (const part of message.parts) {
        if (part.type === 'data-decision' && part.data.proposalId === proposalId) return part.data.approved;
      }
    }
    return undefined;
  }

  /** Sends the last message again, after a reply failed. */
  retry(): void {
    void this._chat().regenerate();
  }

  /** Stops any reply in progress and starts a new, empty conversation with a new session ID. */
  reset(): void {
    void this._chat().stop();
    this._chat.set(this._createChat());
  }

  /**
   * A new conversation with a new session ID. Sends only the newest message, and reloads the store
   * data when the agent reports a change.
   */
  private _createChat(): Chat<ChatMessage> {
    return new Chat<ChatMessage>({
      id: crypto.randomUUID(),
      transport: new DefaultChatTransport({
        api: '/agent/chat',
        prepareSendMessagesRequest: ({ id, messages }) => ({ body: { id, message: messages.at(-1) } }),
      }),
      onData: (part) => {
        if (part.type === 'data-storeChanged') this._store.reload();
      },
    });
  }
}
