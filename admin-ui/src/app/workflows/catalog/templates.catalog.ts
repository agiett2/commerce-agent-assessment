import type { IWorkflow } from '../models/workflow.model';
import { defaultSettings } from './step-types.catalog';

export interface ITemplate {
  name: string;
  description: string;
  workflow: Omit<IWorkflow, 'id'>;
}

/** Starting points, from a plain store routine to an integration for developers. */
export const TEMPLATES: ITemplate[] = [
  {
    name: 'Follow up on stuck orders',
    description: 'Alert sales about large pending orders, and cancel small ones',
    workflow: {
      name: 'Follow up on stuck orders',
      enabled: false,
      trigger: { type: 'order.pending', params: { hours: 48 } },
      steps: [
        {
          id: 'check_value',
          type: 'if',
          match: 'all',
          rules: [{ field: 'trigger.order.total', op: 'gt', value: '200' }],
          settings: defaultSettings(),
          yes: [
            {
              id: 'tell_sales',
              type: 'slack',
              params: {
                channel: '#sales',
                message:
                  'Order {{trigger.order.number}} for ${{trigger.order.total}} has been pending {{trigger.order.hoursOld}} hours. Can someone reach out to {{trigger.order.customer.email}}?',
              },
              settings: defaultSettings(),
            },
          ],
          no: [
            {
              id: 'cancel_order',
              type: 'cancel',
              params: { order: '{{trigger.order.number}}' },
              settings: defaultSettings(),
            },
            {
              id: 'email_customer',
              type: 'email',
              params: {
                to: '{{trigger.order.customer.email}}',
                subject: 'Your order {{trigger.order.number}} was cancelled',
                body: 'Hi {{trigger.order.customer.name}},\n\nWe didn’t receive payment, so we cancelled your order. Your basket is saved if you’d like to try again.',
              },
              settings: defaultSettings(),
            },
          ],
        },
      ],
    },
  },
  {
    name: 'Confirm paid orders',
    description: 'Move paid orders on and thank the customer',
    workflow: {
      name: 'Confirm paid orders',
      enabled: false,
      trigger: { type: 'order.created', params: {} },
      steps: [
        {
          id: 'is_paid',
          type: 'if',
          match: 'all',
          rules: [{ field: 'trigger.order.paymentStatus', op: 'eq', value: 'paid' }],
          settings: defaultSettings(),
          yes: [
            {
              id: 'confirm',
              type: 'status',
              params: { order: '{{trigger.order.number}}', to: 'confirmed' },
              settings: { ...defaultSettings(), approve: false },
            },
            {
              id: 'thank_customer',
              type: 'email',
              params: {
                to: '{{trigger.order.customer.email}}',
                subject: 'Thanks for your order {{trigger.order.number}}',
                body: 'We’re getting it ready.',
              },
              settings: defaultSettings(),
            },
          ],
          no: [],
        },
      ],
    },
  },
  {
    name: 'Sync orders to an ERP',
    description: 'Reshape a webhook payload with code and send it to another API',
    workflow: {
      name: 'Sync orders to an ERP',
      enabled: false,
      trigger: { type: 'webhook', params: { path: 'erp-sync', verify: true } },
      steps: [
        {
          id: 'transform',
          type: 'code',
          params: {
            source:
              '// Convert the webhook payload to the ERP format\nreturn {\n  ref: input.body.id,\n  cents: Math.round(input.body.amount * 100),\n};',
          },
          settings: defaultSettings(),
        },
        {
          id: 'post',
          type: 'http',
          params: {
            method: 'POST',
            url: 'https://erp.example.com/api/orders',
            headers: 'Content-Type: application/json',
            body: '{{steps.transform.result}}',
          },
          settings: { ...defaultSettings(), onError: 'continue', retries: 3 },
        },
        {
          id: 'failed',
          type: 'if',
          match: 'all',
          rules: [{ field: 'steps.post.status', op: 'ne', value: '200' }],
          settings: defaultSettings(),
          yes: [
            {
              id: 'alert',
              type: 'slack',
              params: {
                channel: '#eng-alerts',
                message: 'ERP sync failed for {{trigger.body.id}} (status {{steps.post.status}})',
              },
              settings: defaultSettings(),
            },
          ],
          no: [],
        },
      ],
    },
  },
];
