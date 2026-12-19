import { Component, input } from '@angular/core';
import type { Sentence } from '../../models/workflow.model';

/** A step described in words, with data shown as named chips and test values in bold. */
@Component({
  selector: 'app-sentence',
  // On one line: whitespace between parts would show up inside the sentence.
  // prettier-ignore
  template: `@for (part of parts(); track $index) {@switch (part.kind) {@case ('data') {<span class="data" [class.unknown]="!part.known">{{ part.text }}</span>} @case ('value') {<strong>{{ part.text }}</strong>} @default {<ng-container>{{ part.text }}</ng-container>}}}`,
  styles: `
    .data {
      padding: 0 0.35em;
      border-radius: 4px;
      background: var(--wf-tint);
      color: var(--wf-accent);
      font-weight: 500;
    }
    .unknown {
      background: var(--wf-warn-bg);
      color: var(--wf-warn);
      font-family: ui-monospace, monospace;
      font-size: 0.9em;
    }
    strong {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
  `,
})
export class SentenceText {
  readonly parts = input.required<Sentence>();
}
