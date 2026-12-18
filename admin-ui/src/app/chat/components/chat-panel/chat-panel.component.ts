import { afterRenderEffect, Component, type ElementRef, inject, signal, viewChild } from '@angular/core';
import { ChatSession } from '../../services/chat-session.service';
import { ProposalCard } from '../proposal-card/proposal-card.component';

const EXAMPLES = ['Show pending orders', 'Mark order ORD-1002 as shipped', 'Change the price of HP-BLK-001 to $279.99'];

/**
 * The chat with the store assistant: the conversation, its proposal cards, example requests and the
 * message box.
 */
@Component({
  selector: 'app-chat-panel',
  imports: [ProposalCard],
  templateUrl: './chat-panel.component.html',
  styleUrls: ['./chat-panel.component.css'],
})
export class ChatPanel {
  protected readonly session = inject(ChatSession);
  protected readonly examples = EXAMPLES;
  protected readonly draft = signal('');

  private readonly _log = viewChild.required<ElementRef<HTMLElement>>('log');

  /** Keeps the conversation scrolled to the newest message as replies stream in. */
  constructor() {
    afterRenderEffect(() => {
      this.session.messages();
      this.session.isBusy();
      const log = this._log().nativeElement;
      log.scrollTop = log.scrollHeight;
    });
  }

  /** Whether the draft can be sent: it is not blank and the assistant is not busy with a reply. */
  protected canSend(): boolean {
    return this.draft().trim() !== '' && !this.session.isBusy();
  }

  /** Handles both the button and Enter. Shift+Enter, and Enter while composing (IME), keep typing. */
  protected send(event: Event): void {
    if (event instanceof KeyboardEvent && (event.shiftKey || event.isComposing)) return;
    event.preventDefault();
    if (!this.canSend()) return;
    this.session.send(this.draft().trim());
    this.draft.set('');
  }
}
