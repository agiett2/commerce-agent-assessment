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

  readonly messages = () => this._chat().messages;
  readonly error = () => this._chat().error;
  readonly isBusy = () => ['submitted', 'streaming'].includes(this._chat().status);

  send(text: string): void {
    void this._chat().sendMessage({ text });
  }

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

  retry(): void {
    void this._chat().regenerate();
  }

  reset(): void {
    void this._chat().stop();
    this._chat.set(this._createChat());
  }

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
