import type { IOrder } from '../../store/models/store.model';
import type { TriggerType } from '../models/workflow.model';

const HOUR_MS = 3_600_000;
const capitalize = (word = '') => word.charAt(0).toUpperCase() + word.slice(1);

/** An order as the order triggers provide it, under `trigger.order`. */
export function orderAsTriggerData(
  order: IOrder,
  now = new Date(),
): { order: Record<string, unknown> } {
  const name = [order.billingAddress?.firstName, order.billingAddress?.lastName]
    .map(capitalize)
    .join(' ')
    .trim();
  return {
    order: {
      number: order.orderNumber,
      total: Math.round(order.grandTotal * 100) / 100,
      status: order.status,
      paymentStatus: order.paymentStatus ?? '',
      items: order.lineItems.length,
      hoursOld: Math.max(
        0,
        Math.floor((now.getTime() - new Date(order.createdAt).getTime()) / HOUR_MS),
      ),
      customer: { name, email: order.customerEmail },
    },
  };
}

/** Today in the browser's time zone, as YYYY-MM-DD. */
function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Example data for triggers that do not start from an order. */
export function exampleTriggerData(type: TriggerType, now = new Date()): unknown {
  switch (type) {
    case 'schedule':
      return { date: localDate(now) };
    case 'webhook':
      return { body: { id: 'evt_19', type: 'order.paid', amount: 120 } };
    default:
      return {
        order: {
          number: 'ORD-0000',
          total: 38,
          status: 'pending',
          paymentStatus: 'pending',
          items: 1,
          hoursOld: 61,
          customer: { name: 'Sam Lee', email: 'sam@example.com' },
        },
      };
  }
}
