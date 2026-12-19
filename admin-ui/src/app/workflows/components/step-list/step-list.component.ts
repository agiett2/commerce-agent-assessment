import { Component, inject, input } from '@angular/core';
import type { Branch, ListRef, Step } from '../../models/workflow.model';
import { WorkflowEditor } from '../../services/workflow-editor.service';
import { StepCard } from '../step-card/step-card.component';

/**
 * A list of steps joined by connectors, with a button to add a step at every gap. A condition step
 * shows its Yes and No branches side by side, each one a nested step list.
 */
@Component({
  selector: 'app-step-list',
  imports: [StepCard],
  templateUrl: './step-list.component.html',
  styleUrl: './step-list.component.css',
})
export class StepList {
  readonly steps = input.required<Step[]>();
  readonly ref = input.required<ListRef>();
  /** Whether to offer a gap before the first step, as under the trigger. */
  readonly gapFirst = input(false);

  protected readonly editor = inject(WorkflowEditor);
  protected readonly branches: Branch[] = ['yes', 'no'];

  /** The branch a condition step took in the test run, if it ran. */
  protected taken(stepId: string): Branch | undefined {
    return this.editor.trace().find((entry) => entry.stepId === stepId)?.branch;
  }

  protected branchRef(stepId: string, branch: Branch): ListRef {
    return { stepId, branch };
  }

  /** Whether to offer a gap after this step. Not after a condition that ends a branch: it would be ambiguous. */
  protected gapAfter(step: Step, isLast: boolean): boolean {
    return step.type !== 'if' || this.ref() === 'root' || !isLast;
  }

  protected add(ref: ListRef, index: number): void {
    this.editor.palette.set({ mode: 'step', ref, index });
  }
}
