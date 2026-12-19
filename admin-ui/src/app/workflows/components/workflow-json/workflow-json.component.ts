import {
  afterRenderEffect,
  Component,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { WorkflowEditor } from '../../services/workflow-editor.service';
import { allSteps } from '../../utils/workflow-tree.util';

/**
 * The workflow as JSON, for developers. Edits apply as soon as they form a valid workflow, so the
 * steps and the test run follow along.
 */
@Component({
  selector: 'app-workflow-json',
  template: `
    <div class="bar">
      <p class="muted">The same workflow as the Steps view. Edit it here and the steps update.</p>
      <button type="button" class="btn" (click)="copy()">
        {{ copied() ? 'Copied' : 'Copy JSON' }}
      </button>
    </div>
    <textarea
      #area
      class="field"
      spellcheck="false"
      aria-label="Workflow JSON"
      aria-describedby="json-status"
      (input)="edit(area.value)"
      (change)="editor.commit()"
    ></textarea>
    <p id="json-status" [class.error-text]="error()" [attr.role]="error() ? 'alert' : null">
      {{ error() || status() }}
    </p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 10px;
      width: min(860px, 100%);
      margin: 0 auto;
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: space-between;
      align-items: center;
    }
    .muted,
    p {
      color: var(--wf-muted);
      font-size: 0.9rem;
    }
    textarea {
      min-height: 480px;
      font-family: ui-monospace, 'SF Mono', Menlo, monospace;
      font-size: 0.85rem;
      line-height: 1.5;
      tab-size: 2;
      resize: vertical;
    }
    .error-text {
      color: var(--wf-warn);
    }
  `,
})
export class WorkflowJson {
  protected readonly editor = inject(WorkflowEditor);
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly copied = signal(false);

  private readonly _area = viewChild.required<ElementRef<HTMLTextAreaElement>>('area');

  /** Shows the workflow as it changes elsewhere, such as on undo, but never rewrites text being typed. */
  constructor() {
    afterRenderEffect(() => {
      const workflow = this.editor.workflow();
      const area = this._area().nativeElement;
      if (document.activeElement !== area) {
        area.value = JSON.stringify(workflow, null, 2);
        this.error.set('');
      }
      this.status.set(`Valid. ${allSteps(workflow.steps).length} steps.`);
    });
  }

  protected edit(text: string): void {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (error) {
      this.error.set(`Not valid JSON yet: ${(error as Error).message}`);
      return;
    }
    this.error.set(this.editor.replaceFromJson(value) ?? '');
  }

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this._area().nativeElement.value);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this._area().nativeElement.select();
    }
  }
}
