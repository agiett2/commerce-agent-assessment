export type TriggerType = 'order.pending' | 'order.created' | 'schedule' | 'webhook';
export type ActionType =
  'wait' | 'cancel' | 'status' | 'price' | 'email' | 'slack' | 'http' | 'code';
export type StepType = TriggerType | ActionType | 'if';

/** A step's settings as the administrator entered them. Text may hold `{{path}}` data references. */
export type Params = Record<string, string | number | boolean>;

export type Operator = 'gt' | 'lt' | 'eq' | 'ne' | 'has' | 'empty';

/** One comparison of a condition step, such as "Order total is more than 200". */
export interface IRule {
  field: string;
  op: Operator;
  value: string;
}

/** What a step does when it fails, and whether it waits for a person before changing the store. */
export interface IStepSettings {
  onError: 'stop' | 'continue';
  retries: number;
  approve: boolean;
}

export interface ITrigger {
  type: TriggerType;
  params: Params;
}

export interface IActionStep {
  id: string;
  type: ActionType;
  params: Params;
  settings: IStepSettings;
}

/** Goes down `yes` when its rules hold (all of them, or any one), otherwise down `no`. */
export interface IConditionStep {
  id: string;
  type: 'if';
  match: 'all' | 'any';
  rules: IRule[];
  yes: Step[];
  no: Step[];
  settings: IStepSettings;
}

export type Step = IActionStep | IConditionStep;

export interface IWorkflow {
  id: string;
  name: string;
  enabled: boolean;
  trigger: ITrigger;
  steps: Step[];
}

export type Branch = 'yes' | 'no';

/** Where a list of steps lives: the top level, or one branch of a condition step. */
export type ListRef = 'root' | { stepId: string; branch: Branch };

/** Data a step can use, such as `trigger.order.total`, with the name the administrator sees. */
export interface IDataField {
  path: string;
  label: string;
}

/**
 * A step described in words. Data references become `data` parts, shown by name; in a test run,
 * resolved values become `value` parts.
 */
export type SentencePart =
  | { kind: 'text'; text: string }
  | { kind: 'data'; text: string; known: boolean }
  | { kind: 'value'; text: string };
export type Sentence = SentencePart[];

export type RunStatus = 'ran' | 'approval' | 'failed' | 'skipped';

/** What one step did in a test run. `stepId` is `'trigger'` for the trigger. */
export interface ITraceEntry {
  stepId: string;
  title: string;
  status: RunStatus;
  detail: Sentence;
  output?: unknown;
  branch?: Branch;
}
