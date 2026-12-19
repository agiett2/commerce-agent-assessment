import {
  afterNextRender,
  Component,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TEMPLATES } from '../../catalog/templates.catalog';
import { WorkflowEditor } from '../../services/workflow-editor.service';
import { StepCard } from '../step-card/step-card.component';
import { StepInspector } from '../step-inspector/step-inspector.component';
import { StepList } from '../step-list/step-list.component';
import { StepPalette } from '../step-palette/step-palette.component';
import { TestRunPanel } from '../test-run-panel/test-run-panel.component';
import { WorkflowJson } from '../workflow-json/workflow-json.component';

/**
 * The workflow builder: a toolbar, the flow of steps (or its JSON), and a side panel with the
 * selected step's settings and the live test run.
 */
@Component({
  selector: 'app-workflows-page',
  imports: [StepCard, StepInspector, StepList, StepPalette, TestRunPanel, WorkflowJson],
  templateUrl: './workflows-page.component.html',
  styleUrl: './workflows-page.component.css',
  host: { '(document:keydown)': 'undoShortcut($event)' },
})
export class WorkflowsPage {
  protected readonly editor = inject(WorkflowEditor);
  protected readonly templates = TEMPLATES;
  protected readonly confirmingDelete = signal(false);

  private readonly _canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');

  /** Centres the flow when it is wider than the screen, as on a phone, so the trigger is in view. */
  constructor() {
    afterNextRender(() => {
      const canvas = this._canvas().nativeElement;
      canvas.scrollLeft = (canvas.scrollWidth - canvas.clientWidth) / 2;
    });
  }

  /** Deletes on the second click: a deleted workflow cannot be undone. */
  protected deleteWorkflow(): void {
    if (!this.confirmingDelete()) return this.confirmingDelete.set(true);
    this.confirmingDelete.set(false);
    this.editor.deleteCurrent();
  }

  /** Opens a workflow, or creates one: `new`, or `template:<index>`. */
  protected choose(menu: HTMLSelectElement): void {
    const value = menu.value;
    if (value === 'new') this.editor.create();
    else if (value.startsWith('template:'))
      this.editor.create(Number(value.slice('template:'.length)));
    else this.editor.open(value);
    menu.value = this.editor.workflow().id;
  }

  protected rename(name: string): void {
    this.editor.update((workflow) => (workflow.name = name.trim() || 'Untitled workflow'));
  }

  /** Ctrl+Z and Ctrl+Shift+Z (Cmd on a Mac), except in fields, which have their own undo. */
  protected undoShortcut(event: KeyboardEvent): void {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return;
    if ((event.target as HTMLElement).closest('input, textarea, select')) return;
    event.preventDefault();
    if (event.shiftKey) this.editor.redo();
    else this.editor.undo();
  }
}
