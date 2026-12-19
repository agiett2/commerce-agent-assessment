import { Component, computed, inject, input } from '@angular/core';
import { STEP_TYPES } from '../../catalog/step-types.catalog';
import type { ITrigger, Step } from '../../models/workflow.model';
import { WorkflowEditor } from '../../services/workflow-editor.service';
import { chipFormatter, dataLabels, describeStep } from '../../utils/step-text.util';
import { SentenceText } from '../sentence/sentence.component';
import { StepIcon } from '../step-icon/step-icon.component';

/** A step on the canvas: what it does in words, and badges for problems, approval and the test run. */
@Component({
  selector: 'app-step-card',
  imports: [SentenceText, StepIcon],
  templateUrl: './step-card.component.html',
  styleUrl: './step-card.component.css',
})
export class StepCard {
  readonly step = input.required<Step | ITrigger>();
  /** The step's id, or `'trigger'`. */
  readonly stepId = input.required<string>();

  protected readonly editor = inject(WorkflowEditor);
  protected readonly type = computed(() => STEP_TYPES[this.step().type]);
  protected readonly sentence = computed(() =>
    describeStep(this.step(), chipFormatter(dataLabels(this.editor.workflow()))),
  );
  protected readonly hasProblems = computed(() => this.editor.problemsOf(this.step()).length > 0);
  protected readonly run = computed(() =>
    this.editor.trace().find((entry) => entry.stepId === this.stepId()),
  );
  protected readonly settings = computed(() =>
    'settings' in this.step() ? (this.step() as Step).settings : undefined,
  );
}
