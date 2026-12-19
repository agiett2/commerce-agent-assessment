import { Component, computed, ElementRef, inject, signal } from '@angular/core';
import {
  CATEGORY_LABELS,
  type IFieldDef,
  OPERATORS,
  STEP_TYPES,
} from '../../catalog/step-types.catalog';
import type { IConditionStep, IRule, ITrigger, Operator, Step } from '../../models/workflow.model';
import { WorkflowEditor } from '../../services/workflow-editor.service';
import {
  availableData,
  chipFormatter,
  dataLabels,
  DATA_REFERENCE,
  describeStep,
  valueAt,
} from '../../utils/step-text.util';
import { findStep } from '../../utils/workflow-tree.util';
import { SentenceText } from '../sentence/sentence.component';
import { StepIcon } from '../step-icon/step-icon.component';

const PREVIEW_LENGTH = 140;

/**
 * The settings of the selected step in plain fields, with data from earlier steps one menu away.
 * Step keys, error handling, retries and approval sit under Advanced.
 */
@Component({
  selector: 'app-step-inspector',
  imports: [SentenceText, StepIcon],
  templateUrl: './step-inspector.component.html',
  styleUrl: './step-inspector.component.css',
})
export class StepInspector {
  protected readonly editor = inject(WorkflowEditor);
  private readonly _host = inject(ElementRef) as ElementRef<HTMLElement>;

  protected readonly operators = OPERATORS;
  protected readonly renameError = signal('');

  protected readonly step = this.editor.selected;
  protected readonly isTrigger = computed(() => this.editor.selectedId() === 'trigger');
  protected readonly type = computed(() => STEP_TYPES[this.step().type]);
  protected readonly category = computed(() =>
    this.isTrigger() ? 'Starts the workflow' : CATEGORY_LABELS[this.type().category],
  );
  protected readonly action = computed(() =>
    this.isTrigger() ? undefined : (this.step() as Step),
  );
  protected readonly condition = computed(() =>
    this.step().type === 'if' ? (this.step() as IConditionStep) : undefined,
  );
  protected readonly data = computed(() =>
    availableData(this.editor.workflow(), this.editor.selectedId()),
  );
  protected readonly sentence = computed(() =>
    describeStep(this.step(), chipFormatter(dataLabels(this.editor.workflow()))),
  );
  protected readonly referenceHint = computed(() => `{{steps.${this.editor.selectedId()}.…}}`);
  protected readonly problems = computed(() => this.editor.problemsOf(this.step()));

  /** The data a test run gives each reference: the test data, and the results of steps that ran. */
  private readonly _testContext = computed(() => ({
    trigger: this.editor.triggerData(),
    steps: Object.fromEntries(
      this.editor
        .trace()
        .flatMap((entry) =>
          entry.stepId !== 'trigger' && entry.output ? [[entry.stepId, entry.output]] : [],
        ),
    ),
  }));

  protected paramOf(field: IFieldDef): string | number | boolean {
    return (this.step() as ITrigger).params?.[field.key] ?? '';
  }

  /** How a value that uses data would read with the test data, or nothing for plain values. */
  protected previewOf(value: unknown): string {
    const text = String(value ?? '');
    if (!text.includes('{{')) return '';
    const resolved = text.replace(DATA_REFERENCE, (_, path: string) => {
      const found = valueAt(this._testContext(), path);
      return found == null
        ? '…'
        : typeof found === 'object'
          ? JSON.stringify(found)
          : String(found);
    });
    return resolved.length > PREVIEW_LENGTH ? resolved.slice(0, PREVIEW_LENGTH) + '…' : resolved;
  }

  /** Whether a rule checks data that is not in the menu, such as a path typed in the JSON view. */
  protected isCustomField(field: string): boolean {
    return field !== '' && !this.data().some((option) => option.path === field);
  }

  protected setParam(field: IFieldDef, target: EventTarget | null): void {
    const input = target as HTMLInputElement;
    const value =
      field.kind === 'checkbox'
        ? input.checked
        : field.kind === 'number' && input.value !== ''
          ? Number(input.value)
          : input.value;
    this._edit((step) => ((step as ITrigger).params[field.key] = value));
  }

  /** Puts a data reference at the cursor of a field, and records the change. */
  protected insertData(field: IFieldDef, menu: HTMLSelectElement): void {
    const path = menu.value;
    menu.value = '';
    const input = this._host.nativeElement.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `#field-${field.key}`,
    );
    if (!path || !input) return;
    const reference = `{{${path}}}`;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + reference + input.value.slice(end);
    this.setParam(field, input);
    this.editor.commit();
    input.focus();
    input.setSelectionRange(start + reference.length, start + reference.length);
  }

  protected setRule(index: number, key: keyof IRule, value: string): void {
    this._edit((step) => {
      const rule = (step as IConditionStep).rules[index];
      if (key === 'op') rule.op = value as Operator;
      else rule[key] = value;
    });
  }

  protected setMatch(value: string): void {
    this._edit((step) => ((step as IConditionStep).match = value === 'any' ? 'any' : 'all'));
    this.editor.commit();
  }

  protected addRule(): void {
    this._edit((step) => (step as IConditionStep).rules.push({ field: '', op: 'gt', value: '' }));
    this.editor.commit();
  }

  protected removeRule(index: number): void {
    this._edit((step) => (step as IConditionStep).rules.splice(index, 1));
    this.editor.commit();
  }

  protected setSetting(key: 'approve' | 'onError' | 'retries', target: EventTarget | null): void {
    const input = target as HTMLInputElement;
    this._edit((step) => {
      const settings = (step as Step).settings;
      if (key === 'approve') settings.approve = input.checked;
      else if (key === 'onError')
        settings.onError = input.value === 'continue' ? 'continue' : 'stop';
      else settings.retries = Math.max(0, Math.min(10, Math.floor(Number(input.value) || 0)));
    });
    this.editor.commit();
  }

  protected rename(input: HTMLInputElement): void {
    const error = this.editor.renameStep(this.editor.selectedId(), input.value.trim());
    this.renameError.set(error ?? '');
    if (error) input.value = this.editor.selectedId();
  }

  /** Changes the selected step or trigger, without recording an undo step. */
  private _edit(change: (step: Step | ITrigger) => void): void {
    const id = this.editor.selectedId();
    this.editor.update((workflow) => {
      const step = id === 'trigger' ? workflow.trigger : findStep(workflow.steps, id);
      if (step) change(step);
    });
  }
}
