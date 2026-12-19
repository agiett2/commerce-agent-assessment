import { type Formatter, operatorLabel, say, STEP_TYPES } from '../catalog/step-types.catalog';
import type {
  IDataField,
  ITrigger,
  IWorkflow,
  Sentence,
  SentencePart,
  Step,
} from '../models/workflow.model';
import { allSteps, stepsBefore } from './workflow-tree.util';

/** A data reference in a text field, such as `{{trigger.order.total}}`. */
export const DATA_REFERENCE = /\{\{\s*([\w.]+)\s*\}\}/g;

/** The value at a dotted path, such as `order.customer.name`. */
export function valueAt(source: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (value, key) => (value == null ? undefined : (value as Record<string, unknown>)[key]),
      source,
    );
}

/** The paths of every data reference in a value. */
export function referencesIn(value: unknown): string[] {
  return [...String(value ?? '').matchAll(DATA_REFERENCE)].map((match) => match[1]);
}

const outputLabel = (step: Step, label: string) =>
  `${STEP_TYPES[step.type].label}: ${label.toLowerCase()}`;

/** The data a step can use: what the trigger provides, then the results of the steps before it. */
export function availableData(workflow: IWorkflow, stepId: string): IDataField[] {
  const fields = [...(STEP_TYPES[workflow.trigger.type].data ?? [])];
  const before = stepId === 'trigger' ? [] : (stepsBefore(workflow.steps, stepId) ?? []);
  for (const step of before) {
    for (const output of STEP_TYPES[step.type].outputs ?? []) {
      fields.push({
        path: `steps.${step.id}.${output.path}`,
        label: outputLabel(step, output.label),
      });
    }
  }
  return fields;
}

/** The name of every piece of data in the workflow, by path. */
export function dataLabels(workflow: IWorkflow): Map<string, string> {
  const labels = new Map(
    (STEP_TYPES[workflow.trigger.type].data ?? []).map((field) => [field.path, field.label]),
  );
  for (const step of allSteps(workflow.steps)) {
    labels.set(`steps.${step.id}`, `Result of “${STEP_TYPES[step.type].label}”`);
    for (const output of STEP_TYPES[step.type].outputs ?? []) {
      labels.set(`steps.${step.id}.${output.path}`, outputLabel(step, output.label));
    }
  }
  return labels;
}

/** Shows text as typed, with each data reference as a named chip. */
export function chipFormatter(labels: Map<string, string>): Formatter {
  return (value) => {
    const text = String(value ?? '');
    const parts: SentencePart[] = [];
    let last = 0;
    for (const match of text.matchAll(DATA_REFERENCE)) {
      if (match.index > last) parts.push({ kind: 'text', text: text.slice(last, match.index) });
      const label = labels.get(match[1]);
      parts.push({ kind: 'data', text: label ?? match[1], known: label !== undefined });
      last = match.index + match[0].length;
    }
    if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
    return parts;
  };
}

/** The step or trigger in one sentence, such as "Cancel order [Order number]". */
export function describeStep(step: Step | ITrigger, format: Formatter): Sentence {
  if (step.type !== 'if') return STEP_TYPES[step.type].describe(step.params, format);
  const joiner = step.match === 'any' ? ' or ' : ' and ';
  return say(
    'If ',
    ...step.rules.flatMap((rule, index) => [
      ...(index > 0 ? [joiner] : []),
      rule.field ? format(`{{${rule.field}}}`) : '…',
      ` ${operatorLabel(rule.op)}`,
      ...(rule.op === 'empty' ? [] : [' ', rule.value === '' ? '…' : format(rule.value)]),
    ]),
  );
}
