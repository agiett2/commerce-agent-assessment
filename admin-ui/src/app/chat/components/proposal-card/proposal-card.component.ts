import { Component, input, output } from '@angular/core';
import type { IProposal } from '@agent/contract';

/** Shows a change the agent wants to make and asks the administrator to approve it. */
@Component({
  selector: 'app-proposal-card',
  templateUrl: './proposal-card.component.html',
  styleUrls: ['./proposal-card.component.css'],
})
export class ProposalCard {
  readonly proposal = input.required<IProposal>();
  readonly decision = input<boolean>();
  readonly disabled = input(false);
  readonly decided = output<boolean>();
}
