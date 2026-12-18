import type { IOrder, OrderStatus } from '../models/store.model.js';
import { RuleViolation } from '../models/errors.model.js';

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

/** The statuses an order in `status` may move to next; empty for a final status. */
export function allowedNextStatuses(status: OrderStatus): readonly OrderStatus[] {
  return ALLOWED_TRANSITIONS[status];
}

/**
 * Throws unless `order` may move to `next`: `NO_CHANGE` if it is already there,
 * `REFUND_NOT_SUPPORTED` for a refund status, and `INVALID_TRANSITION`, listing the allowed
 * statuses, for any move the table above does not allow.
 */
export function assertTransition(order: IOrder, next: OrderStatus): void {
  if (order.status === next) {
    throw new RuleViolation('NO_CHANGE', `Order ${order.orderNumber} is already ${humanize(next)}.`);
  }
  if (next === 'refunded' || next === 'partially_refunded') {
    throw new RuleViolation(
      'REFUND_NOT_SUPPORTED',
      'I cannot make refunds. They have to be handled outside this chat.',
    );
  }
  const allowed = allowedNextStatuses(order.status);
  if (!allowed.includes(next)) {
    const options = allowed.length
      ? `It can move to: ${allowed.map(humanize).join(', ')}.`
      : 'That status is final.';
    throw new RuleViolation(
      'INVALID_TRANSITION',
      `Order ${order.orderNumber} is ${humanize(order.status)} and cannot become ${humanize(next)}. ${options}`,
    );
  }
}

/**
 * Whether cancelling `order` should return its items to stock: not once it has shipped, or when it
 * is partially shipped with no shipment recorded. The store API returns every item without a
 * recorded shipment, and setting a status to shipped records none, so it would also restock items
 * that have already left the warehouse.
 */
export function restocksOnCancel({ status, fulfillmentStatus }: IOrder): boolean {
  if (status === 'shipped') return false;
  return status !== 'partially_shipped' || fulfillmentStatus !== 'unfulfilled';
}

/**
 * Turns "ORD-1043", "ord 1043", "#1043" or "1043" into the canonical "ORD-1043". Throws
 * `INVALID_ORDER_NUMBER` for anything else.
 */
export function normalizeOrderNumber(input: string): string {
  const match = /^\s*(?:ORD[-\s]?|#)?(\d+)\s*$/i.exec(input);
  if (!match) {
    throw new RuleViolation('INVALID_ORDER_NUMBER', `"${input}" is not an order number. Expected a format like ORD-1043.`);
  }
  return `ORD-${match[1]}`;
}

/** Makes a status readable in a message, for example "on_hold" as "on hold". */
export function humanize(status: string): string {
  return status.replaceAll('_', ' ');
}
