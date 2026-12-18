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
  template: `
    <div class="title">
      <h2>Store Assistant</h2>
      @if (session.messages().length > 0) {
        <button type="button" class="btn" (click)="session.reset()">New chat</button>
      }
    </div>

    <div #log class="log" role="log" aria-label="Conversation" tabindex="0">
      @if (session.messages().length === 0) {
        <p>Ask me about orders and products, or tell me what to change. I always ask before changing anything.</p>
        @for (example of examples; track example) {
          <button type="button" class="example" (click)="session.send(example)">{{ example }}</button>
        }
      }
      @for (message of session.messages(); track message.id) {
        @for (part of message.parts; track $index) {
          @if (part.type === 'text' && part.text) {
            <p class="message {{ message.role }}">{{ part.text }}</p>
          } @else if (part.type === 'data-proposal') {
            <app-proposal-card
              [proposal]="part.data"
              [decision]="session.decisionOn(part.data.id)"
              [disabled]="session.isBusy()"
              (decided)="session.decide(part.data, $event)"
            />
          }
        }
      }
      @if (session.isBusy()) {
        <p class="working">Working on it...</p>
      }
      @if (session.error(); as error) {
        <div class="error" role="alert">
          {{ error.message }}
          <button type="button" class="retry" (click)="session.retry()">Try again</button>
        </div>
      }
    </div>

    <form (submit)="send($event)">
      <textarea
        class="field"
        rows="2"
        maxlength="4000"
        placeholder="How can I help with your store today?"
        aria-label="Message"
        [value]="draft()"
        (input)="draft.set($any($event.target).value)"
        (keydown.enter)="send($event)"
      ></textarea>
      <button type="submit" class="btn btn-primary" [disabled]="!canSend()">Send</button>
    </form>
  `,
  styleUrl: './chat-panel.component.css',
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
