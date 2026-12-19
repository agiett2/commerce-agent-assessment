import {
  afterRenderEffect,
  Component,
  computed,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  ACTION_TYPES,
  CATEGORY_LABELS,
  type Category,
  STEP_TYPES,
  TRIGGER_TYPES,
} from '../../catalog/step-types.catalog';
import type { StepType, TriggerType } from '../../models/workflow.model';
import { WorkflowEditor } from '../../services/workflow-editor.service';
import { StepIcon } from '../step-icon/step-icon.component';

/** The searchable list of step types, opened to add a step or to change the trigger. */
@Component({
  selector: 'app-step-palette',
  imports: [StepIcon],
  templateUrl: './step-palette.component.html',
  styleUrl: './step-palette.component.css',
})
export class StepPalette {
  protected readonly editor = inject(WorkflowEditor);
  protected readonly types = STEP_TYPES;
  protected readonly query = signal('');

  private readonly _dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly _search = viewChild.required<ElementRef<HTMLInputElement>>('search');

  protected readonly forTrigger = computed(() => this.editor.palette()?.mode === 'trigger');

  /** The matching step types, grouped by category in catalog order. */
  protected readonly groups = computed(() => {
    const words = this.query().trim().toLowerCase();
    const types: StepType[] = this.forTrigger() ? TRIGGER_TYPES : ACTION_TYPES;
    const matches = types.filter((type) =>
      `${STEP_TYPES[type].label} ${STEP_TYPES[type].description} ${type}`
        .toLowerCase()
        .includes(words),
    );
    const categories = [...new Set(matches.map((type) => STEP_TYPES[type].category))];
    return categories.map((category: Category) => ({
      label: CATEGORY_LABELS[category],
      types: matches.filter((type) => STEP_TYPES[type].category === category),
    }));
  });

  /** Opens the dialog whenever the editor asks for it. */
  constructor() {
    afterRenderEffect(() => {
      const dialog = this._dialog().nativeElement;
      if (this.editor.palette() && !dialog.open) {
        this.query.set('');
        this._search().nativeElement.value = '';
        dialog.showModal();
        this._search().nativeElement.focus();
      }
    });
  }

  protected pick(type: StepType): void {
    const request = this.editor.palette();
    this._dialog().nativeElement.close();
    if (request?.mode === 'trigger') this.editor.setTrigger(type as TriggerType);
    else if (request)
      this.editor.addStep(type as Exclude<StepType, TriggerType>, request.ref, request.index);
  }

  /** Enter picks the first match. */
  protected pickFirst(event: Event): void {
    event.preventDefault();
    const first = this.groups()[0]?.types[0];
    if (first) this.pick(first);
  }

  /** Clicking the backdrop, outside the dialog's box, closes it. */
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this._dialog().nativeElement) this._dialog().nativeElement.close();
  }
}
