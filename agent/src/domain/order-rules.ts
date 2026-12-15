import type { Order, OrderStatus } from '../store/types.js';
import { RuleViolation } from './errors.js';

/**
 * Allowed moves between statuses. The store API accepts any transition, so this table is the only
 * thing preventing, for example, a completed order from going back to pending.
 *
 * Refund statuses are absent as targets: they must result from an actual refund, not a label change.
 */
const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'processing', 'on_hold', 'partially_shipped', 'shipped', 'cancelled'],
  confirmed: ['processing', 'on_hold', 'partially_shipped', 'shipped', 'cancelled'],
  processing: ['on_hold', 'partially_shipped', 'shipped', 'cancelled'],
  on_hold: ['confirmed', 'processing', 'cancelled'],
  partially_shipped: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: ['completed'],
  completed: [],
  cancelled: [],
  refunded: [],
  partially_refunded: [],
};

export function allowedNextStatuses(status: OrderStatus): readonly OrderStatus[] {
  return ALLOWED_TRANSITIONS[status];
}

export function assertTransition(order: Order, next: OrderStatus): void {
  if (order.status === next) {
    throw new RuleViolation('NO_CHANGE', `Order ${order.orderNumber} is already ${humanize(next)}.`);
  }
  if (next === 'refunded' || next === 'partially_refunded') {
    throw new RuleViolation(
      'REFUND_NOT_SUPPORTED',
      'Refunds move money, so they cannot be made by changing an order status here.',
    );
  }
  const allowed = allowedNextStatuses(order.status);
  if (!allowed.includes(next)) {
    const options = allowed.length
      ? `It can move to: ${allowed.map(humanize).join(', ')}.`
      : `${humanize(order.status)} is a final status.`;
    throw new RuleViolation(
      'INVALID_TRANSITION',
      `Order ${order.orderNumber} is ${humanize(order.status)} and cannot become ${humanize(next)}. ${options}`,
    );
  }
}

/** Accepts "ORD-1043", "ord 1043", "#1043" and "1043". */
export function normalizeOrderNumber(input: string): string {
  const match = /^\s*(?:ORD[-\s]?|#)?(\d+)\s*$/i.exec(input);
  if (!match) {
    throw new RuleViolation('INVALID_ORDER_NUMBER', `"${input}" is not an order number. Expected a format like ORD-1043.`);
  }
  return `ORD-${match[1]}`;
}

export function humanize(status: string): string {
  return status.replaceAll('_', ' ');
}
