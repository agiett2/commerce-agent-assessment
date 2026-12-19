import { Component, computed, input } from '@angular/core';
import { type IconName, STEP_TYPES } from '../../catalog/step-types.catalog';
import type { StepType } from '../../models/workflow.model';

const PATHS: Record<IconName, string[]> = {
  bolt: ['M13 2 4 14h7l-1 8 9-12h-7z'],
  split: ['M12 3v6M12 9l-6 6v5M12 9l6 6v5'],
  clock: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M12 7v5l3 2'],
  bag: ['M5 8h14l-1 12H6z', 'M9 8V6a3 3 0 0 1 6 0v2'],
  mail: ['M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'm3 7 9 6 9-6'],
  chat: ['M4 5h16v11H9l-5 4z'],
  globe: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18'],
  code: ['m9 7-5 5 5 5M15 7l5 5-5 5'],
};

/** The icon of a step type, coloured by what the step is: a trigger, a developer step or another step. */
@Component({
  selector: 'app-step-icon',
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      @for (d of paths(); track d) {
        <path [attr.d]="d" />
      }
    </svg>
  `,
  host: { '[class]': 'kind()' },
  styles: `
    :host {
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: 8px;
      display: grid;
      place-items: center;
      background: var(--wf-tint);
      color: var(--wf-accent);
    }
    :host(.trigger) {
      background: var(--wf-accent);
      color: white;
    }
    :host(.developer) {
      background: var(--wf-ink);
      color: white;
    }
    svg {
      width: 20px;
      height: 20px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class StepIcon {
  readonly type = input.required<StepType>();

  protected readonly paths = computed(() => PATHS[STEP_TYPES[this.type()].icon]);
  protected readonly kind = computed(() => {
    const def = STEP_TYPES[this.type()];
    return def.forDevelopers ? 'developer' : def.category === 'trigger' ? 'trigger' : '';
  });
}
