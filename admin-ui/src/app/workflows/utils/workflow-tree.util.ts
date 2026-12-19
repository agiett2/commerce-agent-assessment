import type { IWorkflow, ListRef, Step } from '../models/workflow.model';

/** The step with this id, anywhere in the workflow. */
export function findStep(steps: Step[], id: string): Step | undefined {
  for (const step of steps) {
    if (step.id === id) return step;
    if (step.type === 'if') {
      const found = findStep(step.yes, id) ?? findStep(step.no, id);
      if (found) return found;
    }
  }
  return undefined;
}

/** The list holding the step with this id, and the step's index in it. */
export function locateStep(steps: Step[], id: string): { list: Step[]; index: number } | undefined {
  const index = steps.findIndex((step) => step.id === id);
  if (index > -1) return { list: steps, index };
  for (const step of steps) {
    if (step.type === 'if') {
      const found = locateStep(step.yes, id) ?? locateStep(step.no, id);
      if (found) return found;
    }
  }
  return undefined;
}

/** The list a reference points to, or undefined if its condition step no longer exists. */
export function listAt(workflow: IWorkflow, ref: ListRef): Step[] | undefined {
  if (ref === 'root') return workflow.steps;
  const step = findStep(workflow.steps, ref.stepId);
  return step?.type === 'if' ? step[ref.branch] : undefined;
}

/**
 * The steps that always run before this one, in order: earlier steps on its own path, including the
 * condition steps it sits under. Undefined if the step does not exist.
 */
export function stepsBefore(steps: Step[], id: string, before: Step[] = []): Step[] | undefined {
  for (const step of steps) {
    if (step.id === id) return before;
    if (step.type === 'if') {
      const inside = [...before, step];
      const found = stepsBefore(step.yes, id, inside) ?? stepsBefore(step.no, id, inside);
      if (found) return found;
    }
    before = [...before, step];
  }
  return undefined;
}

/** Every step, depth first, in the order they appear. */
export function allSteps(steps: Step[]): Step[] {
  return steps.flatMap((step) =>
    step.type === 'if' ? [step, ...allSteps(step.yes), ...allSteps(step.no)] : [step],
  );
}

/** An unused step id based on the step type, such as `email_2`. */
export function newStepId(workflow: IWorkflow, type: string): string {
  const taken = new Set(allSteps(workflow.steps).map((step) => step.id));
  const base = type.replace(/\W/g, '_');
  let n = 1;
  while (taken.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}
