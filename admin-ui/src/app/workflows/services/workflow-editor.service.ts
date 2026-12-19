import { computed, inject, Service, signal } from '@angular/core';
import { StoreService } from '../../store/services/store.service';
import { defaultSettings, STEP_TYPES } from '../catalog/step-types.catalog';
import { TEMPLATES } from '../catalog/templates.catalog';
import type { ActionType, IWorkflow, ListRef, Step, TriggerType } from '../models/workflow.model';
import {
  isValidStepId,
  stepProblems,
  stepsWithProblems,
  workflowShapeError,
} from '../rules/workflow-validation.rules';
import { exampleTriggerData, orderAsTriggerData } from '../utils/test-data.util';
import { runTest } from '../utils/test-run.util';
import { allSteps, findStep, listAt, locateStep, newStepId } from '../utils/workflow-tree.util';

export const STORAGE_KEY = 'admin.workflows.v1';
const HISTORY_LIMIT = 100;

/** Which data a test run starts from: a real order, the built-in example, or JSON the administrator typed. */
/** The step picker, when open: adding a step at a place in the flow, or changing the trigger. */
export type PaletteRequest = { mode: 'step'; ref: ListRef; index: number } | { mode: 'trigger' };

export type SampleChoice =
  { kind: 'order'; orderId: string } | { kind: 'example' } | { kind: 'custom'; json: string };

const newId = () => `wf_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * The workflows being edited, the selected step, undo history and the live test run. Workflows are
 * kept in this browser's localStorage; the store has no API for them yet.
 */
@Service()
export class WorkflowEditor {
  private readonly _store = inject(StoreService);
  private _past: string[] = [];
  private _future: string[] = [];

  readonly workflows = signal<IWorkflow[]>(this._load());
  readonly currentId = signal(this.workflows()[0].id);
  readonly workflow = computed(
    () => this.workflows().find((w) => w.id === this.currentId()) ?? this.workflows()[0],
  );
  readonly selectedId = signal('trigger');
  readonly view = signal<'steps' | 'json'>('steps');
  readonly tab = signal<'step' | 'test'>('step');
  readonly sample = signal<SampleChoice | undefined>(undefined);
  readonly palette = signal<PaletteRequest | undefined>(undefined);
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);

  /** The selected step, or the trigger. */
  readonly selected = computed(() => {
    const id = this.selectedId();
    return id === 'trigger'
      ? this.workflow().trigger
      : (findStep(this.workflow().steps, id) ?? this.workflow().trigger);
  });

  readonly problemCount = computed(() => stepsWithProblems(this.workflow()));

  /** Recent orders that test runs can use. Read only: a test never changes them. */
  readonly orders = computed(() =>
    this._store.orders.hasValue() ? this._store.orders.value() : [],
  );

  /** The test data in use. Without a choice, the first pending order, then any order, then the example. */
  readonly triggerData = computed(() => {
    const type = this.workflow().trigger.type;
    const choice = this.sample();
    if (choice?.kind === 'custom') {
      try {
        return JSON.parse(choice.json) as unknown;
      } catch {
        // Typing is in progress; the test panel reports the error.
      }
    }
    if (!type.startsWith('order.') || choice?.kind === 'example') return exampleTriggerData(type);
    const orders = this.orders();
    const order =
      (choice?.kind === 'order' && orders.find((o) => o.id === choice.orderId)) ||
      orders.find((o) => o.status === 'pending') ||
      orders[0];
    return order ? orderAsTriggerData(order) : exampleTriggerData(type);
  });

  readonly trace = computed(() => runTest(this.workflow(), this.triggerData()));

  constructor() {
    this._resetHistory();
  }

  /** Problems with one step, or the trigger. */
  problemsOf(step: Step | IWorkflow['trigger']): string[] {
    return stepProblems(this.workflow(), step);
  }

  /**
   * Changes the current workflow without recording an undo step, for typing. Call `commit` once the
   * change is complete. A workflow with problems is switched off.
   */
  update(change: (workflow: IWorkflow) => void): void {
    const next = structuredClone(this.workflow());
    change(next);
    if (next.enabled && stepsWithProblems(next) > 0) next.enabled = false;
    this.workflows.update((all) => all.map((w) => (w.id === next.id ? next : w)));
    if (this.selectedId() !== 'trigger' && !findStep(next.steps, this.selectedId()))
      this.selectedId.set('trigger');
    this._save();
  }

  /** Records the current state as an undo step, if it changed. */
  commit(): void {
    const snapshot = JSON.stringify(this.workflow());
    if (this._past.at(-1) === snapshot) return;
    this._past.push(snapshot);
    if (this._past.length > HISTORY_LIMIT) this._past.shift();
    this._future = [];
    this._syncHistory();
  }

  /** Changes the workflow and records an undo step. */
  change(change: (workflow: IWorkflow) => void): void {
    this.update(change);
    this.commit();
  }

  undo(): void {
    if (this._past.length < 2) return;
    this._future.push(this._past.pop()!);
    this._restore(this._past.at(-1)!);
  }

  redo(): void {
    const next = this._future.pop();
    if (!next) return;
    this._past.push(next);
    this._restore(next);
  }

  select(id: string): void {
    this.selectedId.set(id);
    this.tab.set('step');
  }

  /** Adds a new step of this type at a place in the flow, and selects it. */
  addStep(type: ActionType | 'if', ref: ListRef, index: number): void {
    const id = newStepId(this.workflow(), type);
    const step: Step =
      type === 'if'
        ? {
            id,
            type,
            match: 'all',
            rules: [{ field: '', op: 'gt', value: '' }],
            yes: [],
            no: [],
            settings: defaultSettings(),
          }
        : {
            id,
            type,
            params: structuredClone(STEP_TYPES[type].defaults),
            settings: defaultSettings(),
          };
    this.change((workflow) => listAt(workflow, ref)?.splice(index, 0, step));
    this.select(id);
  }

  setTrigger(type: TriggerType): void {
    this.change(
      (workflow) =>
        (workflow.trigger = { type, params: structuredClone(STEP_TYPES[type].defaults) }),
    );
    this.select('trigger');
    this.sample.set(undefined);
  }

  removeStep(id: string): void {
    let next = 'trigger';
    this.change((workflow) => {
      const place = locateStep(workflow.steps, id);
      if (!place) return;
      place.list.splice(place.index, 1);
      next = (place.list[place.index] ?? place.list[place.index - 1])?.id ?? 'trigger';
    });
    this.selectedId.set(next);
  }

  /** Moves a step up (-1) or down (1) within its own list. */
  moveStep(id: string, by: -1 | 1): void {
    this.change((workflow) => {
      const place = locateStep(workflow.steps, id);
      const to = (place?.index ?? -1) + by;
      if (!place || to < 0 || to >= place.list.length) return;
      [place.list[place.index], place.list[to]] = [place.list[to], place.list[place.index]];
    });
  }

  /** Copies a step, and any steps inside it, right after the original, with new ids. */
  duplicateStep(id: string): void {
    let copyId = id;
    this.change((workflow) => {
      const place = locateStep(workflow.steps, id);
      if (!place) return;
      const copy = structuredClone(place.list[place.index]);
      place.list.splice(place.index + 1, 0, copy);
      for (const step of allSteps([copy])) step.id = '';
      for (const step of allSteps([copy])) step.id = newStepId(workflow, step.type);
      copyId = copy.id;
    });
    this.select(copyId);
  }

  /**
   * Gives a step a new id and updates every reference to its results. Returns why it cannot, if the
   * id is malformed or taken.
   */
  renameStep(id: string, to: string): string | undefined {
    if (to === id) return undefined;
    if (!isValidStepId(to)) return 'Use letters, digits and _, and don’t start with a digit.';
    if (findStep(this.workflow().steps, to)) return `“${to}” is already used by another step.`;
    const references = new RegExp(`steps\\.${id}(?![\\w])`, 'g');
    this.change((workflow) => {
      findStep(workflow.steps, id)!.id = to;
      const renamed = JSON.parse(
        JSON.stringify(workflow).replace(references, `steps.${to}`),
      ) as IWorkflow;
      Object.assign(workflow, renamed);
    });
    this.selectedId.set(to);
    return undefined;
  }

  /** Replaces the workflow with one typed as JSON. Returns why it cannot, if the shape is wrong. */
  replaceFromJson(value: unknown): string | undefined {
    const error = workflowShapeError(value);
    if (error) return error;
    const id = this.workflow().id;
    this.update((workflow) => Object.assign(workflow, value, { id }));
    return undefined;
  }

  setEnabled(enabled: boolean): void {
    if (enabled && this.problemCount() > 0) return;
    this.change((workflow) => (workflow.enabled = enabled));
  }

  /** Creates a workflow from a template, or an empty one, and opens it. */
  create(templateIndex?: number): void {
    const template = templateIndex === undefined ? undefined : TEMPLATES[templateIndex];
    const workflow: IWorkflow = template
      ? { id: newId(), ...structuredClone(template.workflow) }
      : {
          id: newId(),
          name: 'New workflow',
          enabled: false,
          trigger: { type: 'order.created', params: {} },
          steps: [],
        };
    this.workflows.update((all) => [...all, workflow]);
    this.open(workflow.id);
    this._save();
  }

  open(id: string): void {
    this.currentId.set(id);
    this.selectedId.set(this.workflow().steps[0]?.id ?? 'trigger');
    this.sample.set(undefined);
    this._resetHistory();
  }

  /** Deletes the current workflow. The last one is replaced by an empty workflow. */
  deleteCurrent(): void {
    const id = this.workflow().id;
    if (this.workflows().length === 1) this.create();
    this.workflows.update((all) => all.filter((w) => w.id !== id));
    this.open(this.workflows()[0].id);
    this._save();
  }

  private _restore(snapshot: string): void {
    const workflow = JSON.parse(snapshot) as IWorkflow;
    this.workflows.update((all) => all.map((w) => (w.id === workflow.id ? workflow : w)));
    if (this.selectedId() !== 'trigger' && !findStep(workflow.steps, this.selectedId()))
      this.selectedId.set('trigger');
    this._syncHistory();
    this._save();
  }

  private _resetHistory(): void {
    this._past = [JSON.stringify(this.workflow())];
    this._future = [];
    this._syncHistory();
  }

  private _syncHistory(): void {
    this.canUndo.set(this._past.length > 1);
    this.canRedo.set(this._future.length > 0);
  }

  /** The saved workflows that still have a valid shape, or the first template for a new browser. */
  private _load(): IWorkflow[] {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown;
      const valid = Array.isArray(saved)
        ? saved.filter((w: IWorkflow) => !workflowShapeError(w) && typeof w.id === 'string')
        : [];
      if (valid.length) return valid;
    } catch {
      // Storage is unavailable or holds something else; start fresh.
    }
    return [{ id: newId(), ...structuredClone(TEMPLATES[0].workflow) }];
  }

  private _save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.workflows()));
    } catch {
      // Storage is full or blocked; the workflows stay in memory for this visit.
    }
  }
}
