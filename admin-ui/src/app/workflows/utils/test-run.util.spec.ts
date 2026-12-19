import { defaultSettings } from '../catalog/step-types.catalog';
import { TEMPLATES } from '../catalog/templates.catalog';
import type { IWorkflow, Sentence, Step } from '../models/workflow.model';
import { exampleTriggerData } from './test-data.util';
import { runTest } from './test-run.util';

const ORDER = (total: number) => ({
  order: {
    ...(exampleTriggerData('order.pending') as { order: object }).order,
    number: 'ORD-1',
    total,
  },
});
const workflowOf = (steps: Step[]): IWorkflow => ({
  id: 'wf',
  name: 'Test',
  enabled: false,
  trigger: { type: 'order.pending', params: { hours: 48 } },
  steps,
});
const textOf = (sentence: Sentence) => sentence.map((part) => part.text).join('');
const statuses = (workflow: IWorkflow, data: unknown) =>
  Object.fromEntries(runTest(workflow, data).map((entry) => [entry.stepId, entry.status]));

describe('runTest', () => {
  const stuckOrders: IWorkflow = { id: 'wf', ...structuredClone(TEMPLATES[0].workflow) };

  it('goes down Yes for a large order and skips the other branch', () => {
    expect(statuses(stuckOrders, ORDER(250))).toEqual({
      trigger: 'ran',
      check_value: 'ran',
      tell_sales: 'ran',
      cancel_order: 'skipped',
      email_customer: 'skipped',
    });
  });

  it('waits for approval before a store change, then carries on', () => {
    const trace = runTest(stuckOrders, ORDER(38));
    expect(trace.find((entry) => entry.stepId === 'check_value')?.branch).toBe('no');
    const cancel = trace.find((entry) => entry.stepId === 'cancel_order')!;
    expect(cancel.status).toBe('approval');
    expect(textOf(cancel.detail)).toContain('Cancel order ORD-1');
    expect(trace.find((entry) => entry.stepId === 'email_customer')?.status).toBe('ran');
  });

  it('compares numbers as numbers, not as text', () => {
    const workflow = workflowOf([
      {
        id: 'check',
        type: 'if',
        match: 'all',
        rules: [{ field: 'trigger.order.total', op: 'gt', value: '9' }],
        yes: [],
        no: [],
        settings: defaultSettings(),
      },
    ]);
    expect(runTest(workflow, ORDER(10))[1].branch).toBe('yes');
  });

  it('runs code and passes its result to later steps', () => {
    const workflow = workflowOf([
      {
        id: 'double',
        type: 'code',
        params: { source: 'return input.order.total * 2;' },
        settings: defaultSettings(),
      },
      {
        id: 'tell',
        type: 'slack',
        params: { channel: '#ops', message: 'Doubled: {{steps.double.result}}' },
        settings: defaultSettings(),
      },
    ]);
    const trace = runTest(workflow, ORDER(21));
    expect(trace[1].output).toEqual({ result: 42 });
    expect(textOf(trace[2].detail)).toContain('Doubled: 42');
  });

  it('stops at a step that fails, unless that step is set to carry on', () => {
    const failing = (onError: 'stop' | 'continue'): Step => ({
      id: 'broken',
      type: 'code',
      params: { source: 'throw new Error("nope")' },
      settings: { ...defaultSettings(), onError },
    });
    const after: Step = {
      id: 'after',
      type: 'wait',
      params: { hours: 1 },
      settings: defaultSettings(),
    };
    expect(statuses(workflowOf([failing('stop'), after]), ORDER(1))).toMatchObject({
      broken: 'failed',
      after: 'skipped',
    });
    expect(statuses(workflowOf([failing('continue'), after]), ORDER(1))).toMatchObject({
      broken: 'failed',
      after: 'ran',
    });
  });

  it('does not run a step with missing details', () => {
    const workflow = workflowOf([
      { id: 'mail', type: 'email', params: { to: '', subject: '' }, settings: defaultSettings() },
    ]);
    const [, mail] = runTest(workflow, ORDER(1));
    expect(mail.status).toBe('failed');
    expect(textOf(mail.detail)).toContain('Fill in “To”');
  });
});
