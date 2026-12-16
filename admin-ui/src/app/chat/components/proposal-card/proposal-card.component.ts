import { Component, input, output } from '@angular/core';
import type { IProposal } from '@agent/contract';

/** Shows a change the agent wants to make and asks the administrator to approve it. */
@Component({
  selector: 'app-proposal-card',
  template: `
    <section class="card" [attr.aria-label]="proposal().title">
      <h3>{{ proposal().title }}</h3>
      @if (proposal().context; as context) {
        <p class="context">{{ context }}</p>
      }
      <dl>
        @for (change of proposal().changes; track change.field) {
          <dt>{{ change.field }}</dt>
          <dd>
            <del>{{ change.from }}</del>
            <span aria-hidden="true"> → </span>
            <ins>{{ change.to }}</ins>
          </dd>
        }
      </dl>
      @for (warning of proposal().warnings; track warning) {
        <p class="warning">⚠️ {{ warning }}</p>
      }
      @switch (decision()) {
        @case (true) {
          <p class="decision">✓ Confirmed</p>
        }
        @case (false) {
          <p class="decision">✕ Declined</p>
        }
        @default {
          <div class="actions">
            <button type="button" class="btn btn-primary" [disabled]="disabled()" (click)="decided.emit(true)">
              Confirm
            </button>
            <button type="button" class="btn" [disabled]="disabled()" (click)="decided.emit(false)">Decline</button>
          </div>
        }
      }
    </section>
  `,
  styleUrl: './proposal-card.component.css',
})
export class ProposalCard {
  readonly proposal = input.required<IProposal>();
  readonly decision = input<boolean>();
  readonly disabled = input(false);
  readonly decided = output<boolean>();
}
