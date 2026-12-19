import { STEP_TYPES } from '../catalog/step-types.catalog';
import type { IRule, ITraceEntry, IWorkflow, Sentence, Step } from '../models/workflow.model';
import { stepProblems } from '../rules/workflow-validation.rules';
import { dataLabels, DATA_REFERENCE, describeStep, valueAt } from './step-text.util';

interface IContext {
  trigger: unknown;
  steps: Record<string, unknown>;
}

const text = (value: string): Sentence => [{ kind: 'text', text: value }];
const show = (value: unknown) =>
  value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);

/** Replaces each data reference in a value with the data it names. */
function resolver(context: IContext): (value: unknown) => string {
  return (value) =>
    String(value ?? '').replace(DATA_REFERENCE, (_, path: string) => show(valueAt(context, path)));
}

/** Whether a rule holds. Compares as numbers when both sides are numbers, and as text otherwise. */
function holds(rule: IRule, context: IContext): boolean {
  const left = valueAt(context, rule.field);
  const right = resolver(context)(rule.value);
  const [a, b] = [Number(left), Number(right)];
  const numeric =
    left !== '' && left != null && right.trim() !== '' && !Number.isNaN(a) && !Number.isNaN(b);
  switch (rule.op) {
    case 'gt':
      return numeric && a > b;
    case 'lt':
      return numeric && a < b;
    case 'eq':
      return numeric ? a === b : show(left) === right;
    case 'ne':
      return numeric ? a !== b : show(left) !== right;
    case 'has':
      return show(left).toLowerCase().includes(right.toLowerCase());
    case 'empty':
      return left == null || left === '';
  }
}

/**
 * Runs the workflow against sample trigger data without calling anything: store changes, messages
 * and requests are simulated. Code steps do run, in the browser. Returns what each step did,
 * including the ones the run did not reach.
 */
export function runTest(workflow: IWorkflow, triggerData: unknown): ITraceEntry[] {
  const context: IContext = { trigger: triggerData, steps: {} };
  const resolve = resolver(context);
  const values = (value: unknown): Sentence => [{ kind: 'value', text: resolve(value) }];
  const labels = dataLabels(workflow);
  const trace: ITraceEntry[] = [];
  const title = (step: Step) => STEP_TYPES[step.type].label;

  const triggerProblems = stepProblems(workflow, workflow.trigger);
  trace.push({
    stepId: 'trigger',
    title: STEP_TYPES[workflow.trigger.type].label,
    status: triggerProblems.length ? 'failed' : 'ran',
    detail: triggerProblems.length
      ? text(triggerProblems.join('. ') + '.')
      : describeStep(workflow.trigger, values),
    output: triggerData,
  });

  const skip = (steps: Step[]) => {
    for (const step of steps) {
      trace.push({
        stepId: step.id,
        title: title(step),
        status: 'skipped',
        detail: text('Not reached in this run.'),
      });
      if (step.type === 'if') {
        skip(step.yes);
        skip(step.no);
      }
    }
  };

  /** Reports a failure. Returns whether the workflow goes on, which depends on the step's settings. */
  const fail = (step: Step, reason: string): boolean => {
    const goesOn = step.settings.onError === 'continue';
    const then = goesOn
      ? 'The step is skipped and the workflow goes on.'
      : 'The workflow stops here.';
    trace.push({
      stepId: step.id,
      title: title(step),
      status: 'failed',
      detail: text(`${reason} ${then}`),
    });
    return goesOn;
  };

  /** Runs a list of steps. Returns false when the workflow stopped. */
  const run = (steps: Step[]): boolean => {
    for (const [index, step] of steps.entries()) {
      const stop = () => {
        skip(steps.slice(index + 1));
        return false;
      };
      const problems = stepProblems(workflow, step);
      if (problems.length) {
        if (fail(step, problems.join('. ') + '.')) continue;
        return stop();
      }

      if (step.type === 'if') {
        const results = step.rules.map((rule) => holds(rule, context));
        const yes = step.match === 'any' ? results.some(Boolean) : results.every(Boolean);
        const reasons = step.rules.flatMap((rule, i): Sentence => [
          ...(i > 0 ? text(', ') : []),
          {
            kind: 'data',
            text: labels.get(rule.field) ?? rule.field,
            known: labels.has(rule.field),
          },
          ...text(' is '),
          { kind: 'value', text: show(valueAt(context, rule.field)) || 'empty' },
          ...text(results[i] ? ' ✓' : ' ✗'),
        ]);
        trace.push({
          stepId: step.id,
          title: title(step),
          status: 'ran',
          detail: [...reasons, ...text(`. Goes down “${yes ? 'Yes' : 'No'}”.`)],
          branch: yes ? 'yes' : 'no',
        });
        const finished = run(yes ? step.yes : step.no);
        skip(yes ? step.no : step.yes);
        if (!finished) return stop();
        continue;
      }

      const type = STEP_TYPES[step.type];
      let output: Record<string, unknown>;
      if (step.type === 'code') {
        try {
          const code = new Function('input', 'steps', String(step.params['source']));
          output = {
            result: code(structuredClone(context.trigger), structuredClone(context.steps)),
          };
        } catch (error) {
          if (fail(step, `The code threw: ${(error as Error).message}.`)) continue;
          return stop();
        }
      } else {
        output = type.simulate?.(step.params, resolve) ?? {};
      }
      context.steps[step.id] = output;

      const said = describeStep(step, values);
      if (type.writes && step.settings.approve) {
        trace.push({
          stepId: step.id,
          title: title(step),
          status: 'approval',
          detail: [
            ...text('Asks a person to approve, then: '),
            ...said,
            ...text('. The store isn’t changed in a test.'),
          ],
          output,
        });
      } else {
        const note =
          type.category === 'store'
            ? '. The store isn’t changed in a test.'
            : type.category === 'messages' || step.type === 'http'
              ? '. Nothing is sent in a test.'
              : step.type === 'wait'
                ? '. A test doesn’t wait.'
                : '.';
        trace.push({
          stepId: step.id,
          title: title(step),
          status: 'ran',
          detail: [...said, ...text(note)],
          output,
        });
      }
    }
    return true;
  };

  if (!triggerProblems.length) run(workflow.steps);
  else skip(workflow.steps);
  return trace;
}
