import { ORDER_STATUSES } from '../../store/models/store.model';
import type {
  ActionType,
  IDataField,
  IStepSettings,
  Operator,
  Params,
  Sentence,
  SentencePart,
  StepType,
  TriggerType,
} from '../models/workflow.model';

export type Category = 'trigger' | 'logic' | 'store' | 'messages' | 'developer';
export type IconName = 'bolt' | 'split' | 'clock' | 'bag' | 'mail' | 'chat' | 'globe' | 'code';

/** Turns a value the administrator entered into sentence parts: data chips, or resolved values. */
export type Formatter = (value: unknown) => SentencePart[];

export interface IFieldDef {
  key: string;
  label: string;
  kind: 'text' | 'textarea' | 'code' | 'number' | 'select' | 'time' | 'checkbox';
  required?: boolean;
  /** Whether the field offers "Insert data" and may hold `{{path}}` references. */
  acceptsData?: boolean;
  unit?: string;
  options?: readonly (readonly [value: string, label: string])[];
  help?: string;
}

export interface IStepTypeDef {
  category: Category;
  label: string;
  description: string;
  icon: IconName;
  forDevelopers?: boolean;
  /** Changes store data, so by default it waits for a person to approve. */
  writes?: boolean;
  fields: IFieldDef[];
  defaults: Params;
  /** For triggers: the data the trigger provides. */
  data?: IDataField[];
  /** For actions: the results later steps can use, as `steps.<id>.<key>`. */
  outputs?: IDataField[];
  describe(params: Params, format: Formatter): Sentence;
  /** What the step returns in a test run, which never calls anything. */
  simulate?(params: Params, resolve: (value: unknown) => string): Record<string, unknown>;
}

export const CATEGORY_LABELS: Record<Category, string> = {
  trigger: 'Starts the workflow',
  logic: 'Logic',
  store: 'Store changes',
  messages: 'Messages',
  developer: 'For developers',
};

export const OPERATORS: readonly (readonly [Operator, string])[] = [
  ['gt', 'is more than'],
  ['lt', 'is less than'],
  ['eq', 'is'],
  ['ne', 'is not'],
  ['has', 'contains'],
  ['empty', 'is empty'],
];

export const operatorLabel = (op: Operator): string =>
  OPERATORS.find(([value]) => value === op)?.[1] ?? op;

/** Joins text and formatted parts into one sentence. */
export function say(...pieces: (string | SentencePart[])[]): Sentence {
  return pieces.flatMap((piece) =>
    typeof piece === 'string' ? [{ kind: 'text' as const, text: piece }] : piece,
  );
}

const ORDER_DATA: IDataField[] = [
  { path: 'trigger.order.number', label: 'Order number' },
  { path: 'trigger.order.total', label: 'Order total' },
  { path: 'trigger.order.status', label: 'Order status' },
  { path: 'trigger.order.paymentStatus', label: 'Payment status' },
  { path: 'trigger.order.items', label: 'Number of items' },
  { path: 'trigger.order.hoursOld', label: 'Hours since it was placed' },
  { path: 'trigger.order.customer.name', label: 'Customer name' },
  { path: 'trigger.order.customer.email', label: 'Customer email' },
];

const ORDER_FIELD: IFieldDef = {
  key: 'order',
  label: 'Order number',
  kind: 'text',
  required: true,
  acceptsData: true,
};
const STATUS_OPTIONS = ORDER_STATUSES.map((status) => [status, status.replace(/_/g, ' ')] as const);
const optionLabel = (field: IFieldDef, value: unknown) =>
  field.options?.find(([option]) => option === value)?.[1] ?? String(value ?? '');

const STATUS_FIELD: IFieldDef = {
  key: 'to',
  label: 'New status',
  kind: 'select',
  options: STATUS_OPTIONS,
};

export const STEP_TYPES: Record<StepType, IStepTypeDef> = {
  'order.pending': {
    category: 'trigger',
    label: 'Order stays pending',
    description: 'An order is still pending after a set time',
    icon: 'bolt',
    fields: [
      {
        key: 'hours',
        label: 'Pending for at least',
        kind: 'number',
        unit: 'hours',
        required: true,
      },
    ],
    defaults: { hours: 48 },
    data: ORDER_DATA,
    describe: (p, f) => say('When an order has been pending for ', f(p['hours']), ' hours'),
  },
  'order.created': {
    category: 'trigger',
    label: 'New order is placed',
    description: 'Runs once for every new order',
    icon: 'bolt',
    fields: [],
    defaults: {},
    data: ORDER_DATA,
    describe: () => say('When a new order is placed'),
  },
  schedule: {
    category: 'trigger',
    label: 'On a schedule',
    description: 'Every hour, day or week',
    icon: 'clock',
    fields: [
      {
        key: 'every',
        label: 'Repeat',
        kind: 'select',
        options: [
          ['day', 'Every day'],
          ['monday', 'Every Monday'],
          ['hour', 'Every hour'],
        ],
      },
      { key: 'at', label: 'At', kind: 'time' },
    ],
    defaults: { every: 'day', at: '09:00' },
    data: [{ path: 'trigger.date', label: 'Today’s date' }],
    describe: (p, f) =>
      p['every'] === 'hour'
        ? say('Every hour')
        : say(
            p['every'] === 'monday' ? 'Every Monday at ' : 'Every day at ',
            f(p['at'] || '09:00'),
          ),
  },
  webhook: {
    category: 'trigger',
    label: 'Incoming webhook',
    description: 'Another system sends a request',
    icon: 'globe',
    forDevelopers: true,
    fields: [
      { key: 'path', label: 'Path', kind: 'text', required: true, unit: 'after /hooks/' },
      { key: 'verify', label: 'Reject requests without a valid signature', kind: 'checkbox' },
    ],
    defaults: { path: '', verify: true },
    data: [{ path: 'trigger.body', label: 'Request body' }],
    describe: (p, f) => say('When a request arrives at /hooks/', f(p['path'])),
  },
  if: {
    category: 'logic',
    label: 'Check a condition',
    description: 'Go one way if something is true, another if not',
    icon: 'split',
    fields: [],
    defaults: {},
    // Condition steps are described from their rules; see describeStep.
    describe: () => [],
  },
  wait: {
    category: 'logic',
    label: 'Wait',
    description: 'Pause before the next step',
    icon: 'clock',
    fields: [{ key: 'hours', label: 'Wait for', kind: 'number', unit: 'hours', required: true }],
    defaults: { hours: 24 },
    describe: (p, f) => say('Wait ', f(p['hours']), ' hours'),
    simulate: () => ({}),
  },
  cancel: {
    category: 'store',
    label: 'Cancel an order',
    description: 'Sets the order’s status to cancelled',
    icon: 'bag',
    writes: true,
    fields: [ORDER_FIELD],
    defaults: { order: '{{trigger.order.number}}' },
    outputs: [{ path: 'status', label: 'New status' }],
    describe: (p, f) => say('Cancel order ', f(p['order'])),
    simulate: () => ({ status: 'cancelled' }),
  },
  status: {
    category: 'store',
    label: 'Change order status',
    description: 'Confirmed, shipped, delivered and more',
    icon: 'bag',
    writes: true,
    fields: [ORDER_FIELD, STATUS_FIELD],
    defaults: { order: '{{trigger.order.number}}', to: 'confirmed' },
    outputs: [{ path: 'status', label: 'New status' }],
    describe: (p, f) =>
      say('Mark order ', f(p['order']), ` as ${optionLabel(STATUS_FIELD, p['to'])}`),
    simulate: (p) => ({ status: p['to'] }),
  },
  price: {
    category: 'store',
    label: 'Change a price',
    description: 'Set the price of one SKU',
    icon: 'bag',
    writes: true,
    fields: [
      { key: 'sku', label: 'SKU', kind: 'text', required: true, acceptsData: true },
      {
        key: 'price',
        label: 'New price',
        kind: 'text',
        unit: 'dollars',
        required: true,
        acceptsData: true,
      },
    ],
    defaults: { sku: '', price: '' },
    outputs: [{ path: 'price', label: 'New price' }],
    describe: (p, f) => say('Set the price of ', f(p['sku']), ' to $', f(p['price'])),
    simulate: (p, resolve) => ({ price: Number(resolve(p['price'])) }),
  },
  email: {
    category: 'messages',
    label: 'Send an email',
    description: 'To a customer or your team',
    icon: 'mail',
    fields: [
      { key: 'to', label: 'To', kind: 'text', required: true, acceptsData: true },
      { key: 'subject', label: 'Subject', kind: 'text', required: true, acceptsData: true },
      { key: 'body', label: 'Message', kind: 'textarea', acceptsData: true },
    ],
    defaults: { to: '{{trigger.order.customer.email}}', subject: '', body: '' },
    outputs: [{ path: 'id', label: 'Message ID' }],
    describe: (p, f) => say('Email ', f(p['to']), ': “', f(p['subject']), '”'),
    simulate: () => ({ id: 'test-message' }),
  },
  slack: {
    category: 'messages',
    label: 'Post to a team channel',
    description: 'A message in your team chat',
    icon: 'chat',
    fields: [
      { key: 'channel', label: 'Channel', kind: 'text', required: true },
      { key: 'message', label: 'Message', kind: 'textarea', required: true, acceptsData: true },
    ],
    defaults: { channel: '#sales', message: '' },
    describe: (p, f) => say('Post in ', f(p['channel']), ': “', f(p['message']), '”'),
    simulate: () => ({}),
  },
  http: {
    category: 'developer',
    label: 'HTTP request',
    description: 'Call any API',
    icon: 'globe',
    forDevelopers: true,
    fields: [
      {
        key: 'method',
        label: 'Method',
        kind: 'select',
        options: ['POST', 'GET', 'PUT', 'PATCH', 'DELETE'].map(
          (method) => [method, method] as const,
        ),
      },
      { key: 'url', label: 'URL', kind: 'text', required: true, acceptsData: true },
      { key: 'headers', label: 'Headers, one per line', kind: 'code' },
      { key: 'body', label: 'Body', kind: 'code', acceptsData: true },
    ],
    defaults: { method: 'POST', url: '', headers: 'Content-Type: application/json', body: '' },
    outputs: [
      { path: 'status', label: 'Status code' },
      { path: 'body', label: 'Response body' },
    ],
    describe: (p, f) => say(`${p['method'] || 'POST'} `, f(p['url'])),
    simulate: () => ({ status: 200, body: { ok: true } }),
  },
  code: {
    category: 'developer',
    label: 'Run code',
    description: 'Transform data with JavaScript',
    icon: 'code',
    forDevelopers: true,
    fields: [
      {
        key: 'source',
        label: 'JavaScript',
        kind: 'code',
        required: true,
        help: 'input holds the trigger data, and steps the results of earlier steps. What you return is this step’s result.',
      },
    ],
    defaults: { source: 'return input;' },
    outputs: [{ path: 'result', label: 'Result' }],
    describe: () => say('Run custom JavaScript'),
  },
};

export const TRIGGER_TYPES = (Object.keys(STEP_TYPES) as StepType[]).filter(
  (type): type is TriggerType => STEP_TYPES[type].category === 'trigger',
);
export const ACTION_TYPES = (Object.keys(STEP_TYPES) as StepType[]).filter(
  (type): type is ActionType | 'if' => STEP_TYPES[type].category !== 'trigger',
);

export const defaultSettings = (): IStepSettings => ({
  onError: 'stop',
  retries: 0,
  approve: true,
});
