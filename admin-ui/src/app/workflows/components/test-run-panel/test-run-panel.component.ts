import { CurrencyPipe, JsonPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { WorkflowEditor } from '../../services/workflow-editor.service';
import { SentenceText } from '../sentence/sentence.component';

/**
 * The live test run: which data it starts from, a summary, and what each step did. It updates on
 * every edit and never changes the store or sends anything.
 */
@Component({
  selector: 'app-test-run-panel',
  imports: [CurrencyPipe, JsonPipe, SentenceText],
  templateUrl: './test-run-panel.component.html',
  styleUrl: './test-run-panel.component.css',
})
export class TestRunPanel {
  protected readonly editor = inject(WorkflowEditor);
  protected readonly jsonError = signal('');

  protected readonly usesOrders = computed(() =>
    this.editor.workflow().trigger.type.startsWith('order.'),
  );
  protected readonly custom = computed(() => this.editor.sample()?.kind === 'custom');

  /** The order the test uses, when it uses one. */
  protected readonly orderNumber = computed(
    () => (this.editor.triggerData() as { order?: { number?: string } }).order?.number,
  );

  protected readonly summary = computed(() => {
    const counts = { ran: 0, approval: 0, failed: 0, skipped: 0 };
    for (const entry of this.editor.trace()) counts[entry.status]++;
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    if (counts.failed) return `${plural(counts.failed, 'step')} would fail`;
    return [
      `${plural(counts.ran + counts.approval, 'step')} run`,
      counts.approval
        ? `${counts.approval} ${counts.approval === 1 ? 'waits' : 'wait'} for approval`
        : '',
      counts.skipped ? `${counts.skipped} skipped` : '',
    ]
      .filter(Boolean)
      .join(', ');
  });

  protected readonly sampleJson = computed(() => {
    const choice = this.editor.sample();
    return choice?.kind === 'custom'
      ? choice.json
      : JSON.stringify(this.editor.triggerData(), null, 2);
  });

  protected chooseOrder(value: string): void {
    this.jsonError.set('');
    this.editor.sample.set(
      value === 'example' ? { kind: 'example' } : { kind: 'order', orderId: value },
    );
  }

  protected editJson(json: string): void {
    try {
      JSON.parse(json);
      this.jsonError.set('');
    } catch (error) {
      this.jsonError.set(`Not valid JSON yet: ${(error as Error).message}`);
    }
    this.editor.sample.set({ kind: 'custom', json });
  }

  protected resetSample(): void {
    this.jsonError.set('');
    this.editor.sample.set(undefined);
  }
}
