import { defaultSettings } from '../catalog/step-types.catalog';
import { TEMPLATES } from '../catalog/templates.catalog';
import type { IWorkflow } from '../models/workflow.model';
import { stepProblems, stepsWithProblems, workflowShapeError } from './workflow-validation.rules';

const template = (index: number): IWorkflow => ({
  id: 'wf',
  ...structuredClone(TEMPLATES[index].workflow),
});

describe('stepProblems', () => {
  it.each(TEMPLATES.map((t, i) => [t.name, i]))(
    'finds nothing wrong with the template "%s"',
    (_, index) => {
      expect(stepsWithProblems(template(index as number))).toBe(0);
    },
  );

  it('names a required field that is empty', () => {
    const workflow = template(0);
    workflow.steps.push({
      id: 'mail',
      type: 'email',
      params: { to: 'a@b.c', subject: ' ' },
      settings: defaultSettings(),
    });
    expect(stepProblems(workflow, workflow.steps[1])).toEqual(['Fill in “Subject”']);
  });

  it('reports a step that uses the result of a later step', () => {
    const workflow = template(2);
    const [transform, post] = workflow.steps;
    workflow.steps = [post, transform, ...workflow.steps.slice(2)];
    expect(stepProblems(workflow, post)).toEqual([
      'Uses “Run code: result” before that step has run',
    ]);
  });

  it('reports data the trigger does not provide', () => {
    const workflow = template(0);
    workflow.trigger = { type: 'schedule', params: { every: 'day', at: '09:00' } };
    expect(stepProblems(workflow, workflow.steps[0])).toEqual([
      '“trigger.order.total” isn’t available from the “On a schedule” trigger',
    ]);
  });

  it('asks for a value for each comparison except "is empty"', () => {
    const workflow = template(0);
    const check = workflow.steps[0];
    if (check.type !== 'if') throw new Error('expected a condition');
    check.rules = [
      { field: 'trigger.order.total', op: 'gt', value: '' },
      { field: 'trigger.order.customer.name', op: 'empty', value: '' },
    ];
    expect(stepProblems(workflow, check)).toEqual(['Give condition 1 a value']);
  });
});

describe('workflowShapeError', () => {
  it('accepts every template', () => {
    for (const index of TEMPLATES.keys())
      expect(workflowShapeError(template(index))).toBeUndefined();
  });

  it.each([
    [{ ...template(0), trigger: { type: 'nope', params: {} } }, '"trigger.type" must be one of'],
    [{ ...template(0), steps: [{ ...template(0).steps[0], id: '1bad' }] }, 'steps[0].id must be'],
    [{ ...template(2), steps: [template(2).steps[0], template(2).steps[0]] }, 'is used twice'],
  ])('explains what is wrong', (value, message) => {
    expect(workflowShapeError(value)).toContain(message);
  });
});
