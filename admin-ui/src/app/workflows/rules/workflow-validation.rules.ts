import { ACTION_TYPES, OPERATORS, STEP_TYPES, TRIGGER_TYPES } from '../catalog/step-types.catalog';
import type { ITrigger, IWorkflow, Step } from '../models/workflow.model';
import { dataLabels, referencesIn } from '../utils/step-text.util';
import { allSteps, findStep, stepsBefore } from '../utils/workflow-tree.util';

const STEP_ID = /^[A-Za-z_]\w*$/;

/**
 * What the administrator must fix before this step can run, in plain words: missing details, and
 * data that is not available where the step uses it. Empty when the step is ready.
 */
export function stepProblems(workflow: IWorkflow, step: Step | ITrigger): string[] {
  const problems: string[] = [];
  const references: string[] = [];

  if (step.type === 'if') {
    if (step.rules.length === 0) problems.push('Add at least one condition');
    step.rules.forEach((rule, index) => {
      if (!rule.field) problems.push(`Choose what condition ${index + 1} checks`);
      else if (rule.op !== 'empty' && rule.value.trim() === '')
        problems.push(`Give condition ${index + 1} a value`);
      if (rule.field) references.push(rule.field);
      references.push(...referencesIn(rule.value));
    });
  } else {
    for (const field of STEP_TYPES[step.type].fields) {
      const value = step.params[field.key];
      if (field.required && (value === undefined || String(value).trim() === ''))
        problems.push(`Fill in “${field.label}”`);
      references.push(...referencesIn(value));
    }
  }

  const isTrigger = !('id' in step);
  const before = isTrigger
    ? []
    : (stepsBefore(workflow.steps, step.id) ?? []).map((earlier) => earlier.id);
  const triggerData = STEP_TYPES[workflow.trigger.type].data ?? [];
  const labels = dataLabels(workflow);
  const name = (path: string) => labels.get(path) ?? path;

  for (const path of new Set(references)) {
    if (path.startsWith('steps.')) {
      const id = path.split('.')[1];
      if (!findStep(workflow.steps, id)) problems.push(`Uses a step that doesn’t exist: ${path}`);
      else if (!before.includes(id)) problems.push(`Uses “${name(path)}” before that step has run`);
    } else if (path.startsWith('trigger.')) {
      const provided = triggerData.some(
        (field) => path === field.path || path.startsWith(field.path + '.'),
      );
      if (!provided)
        problems.push(
          `“${name(path)}” isn’t available from the “${STEP_TYPES[workflow.trigger.type].label}” trigger`,
        );
    } else {
      problems.push(`Unknown data: ${path}`);
    }
  }
  return problems;
}

/** How many steps, the trigger included, still need something fixed. */
export function stepsWithProblems(workflow: IWorkflow): number {
  return [workflow.trigger, ...allSteps(workflow.steps)].filter(
    (step) => stepProblems(workflow, step).length > 0,
  ).length;
}

/** Whether a step id may be used: letters, digits and underscores, starting with a letter or underscore. */
export const isValidStepId = (id: string): boolean => STEP_ID.test(id);

/**
 * Why a value is not a well-formed workflow, for JSON typed by the administrator; undefined if it is
 * one. This checks the shape only: missing details are reported by `stepProblems`.
 */
export function workflowShapeError(value: unknown): string | undefined {
  const isObject = (candidate: unknown): candidate is Record<string, unknown> =>
    typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate);
  if (!isObject(value)) return 'The workflow must be an object.';
  if (typeof value['name'] !== 'string') return '"name" must be text.';
  const trigger = value['trigger'];
  if (!isObject(trigger) || !TRIGGER_TYPES.includes(trigger['type'] as never)) {
    return `"trigger.type" must be one of: ${TRIGGER_TYPES.join(', ')}.`;
  }
  if (!isObject(trigger['params'])) return '"trigger.params" must be an object.';
  if (!Array.isArray(value['steps'])) return '"steps" must be a list.';

  const ids = new Set<string>();
  const check = (steps: unknown[], where: string): string | undefined => {
    for (const [index, step] of steps.entries()) {
      const at = `${where}[${index}]`;
      if (!isObject(step)) return `${at} must be an object.`;
      if (!ACTION_TYPES.includes(step['type'] as never))
        return `${at}.type must be one of: ${ACTION_TYPES.join(', ')}.`;
      if (typeof step['id'] !== 'string' || !isValidStepId(step['id'])) {
        return `${at}.id must be letters, digits or _, and not start with a digit.`;
      }
      if (ids.has(step['id'])) return `${at}.id "${step['id']}" is used twice.`;
      ids.add(step['id']);
      const settings = step['settings'];
      if (!isObject(settings) || !['stop', 'continue'].includes(settings['onError'] as string)) {
        return `${at}.settings.onError must be "stop" or "continue".`;
      }
      if (step['type'] === 'if') {
        if (!['all', 'any'].includes(step['match'] as string))
          return `${at}.match must be "all" or "any".`;
        const rules = step['rules'];
        if (!Array.isArray(rules)) return `${at}.rules must be a list.`;
        for (const [r, rule] of rules.entries()) {
          if (
            !isObject(rule) ||
            typeof rule['field'] !== 'string' ||
            typeof rule['value'] !== 'string'
          ) {
            return `${at}.rules[${r}] needs "field" and "value" as text.`;
          }
          if (!OPERATORS.some(([op]) => op === rule['op'])) {
            return `${at}.rules[${r}].op must be one of: ${OPERATORS.map(([op]) => op).join(', ')}.`;
          }
        }
        if (!Array.isArray(step['yes']) || !Array.isArray(step['no']))
          return `${at} needs "yes" and "no" lists.`;
        const inner = check(step['yes'], `${at}.yes`) ?? check(step['no'], `${at}.no`);
        if (inner) return inner;
      } else if (!isObject(step['params'])) {
        return `${at}.params must be an object.`;
      }
    }
    return undefined;
  };
  return check(value['steps'], 'steps');
}
