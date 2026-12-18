import { z } from 'zod';
import { RuleViolation } from '../../domain/models/errors.model.js';
import {
  allowedNextStatuses,
  assertTransition,
  humanize,
  normalizeOrderNumber,
  restocksOnCancel,
} from '../../domain/rules/order.rules.js';
import { formatPrice } from '../../domain/rules/product.rules.js';
import type { Logger } from '../../logger.js';
import type { IOrderStore } from '../../domain/models/store-port.model.js';
import { type IOrder, ORDER_STATUSES, type OrderStatus } from '../../domain/models/store.model.js';
import { defineReadTool, defineWriteTool } from '../utils/define-tool.util.js';

const MAX_LISTED_ORDERS = 20;
const orderNumber = z.string().describe('Order number, for example ORD-1043');

/**
 * The order tools the model can call: look up one order, list orders, and propose a status change
 * or cancellation.
 */
export function createOrderTools(store: IOrderStore, logger: Logger) {
  return [
    defineReadTool(
      {
        name: 'get_order',
        description: 'Look up one order: status, payment, customer, items, total, and which statuses it can move to.',
        parameters: z.object({ orderNumber }),
        read: async (input) => {
          const order = await requireOrder(store, input.orderNumber);
          return { ...summarize(order), canMoveTo: allowedNextStatuses(order.status) };
        },
      },
      logger,
    ),

    defineReadTool(
      {
        name: 'list_orders',
        description: `List up to ${MAX_LISTED_ORDERS} orders, optionally filtered by status or customer email. To find the newest or oldest order, choose the sort and take the first result.`,
        parameters: z.object({
          status: z.enum(ORDER_STATUSES).optional(),
          sort: z.enum(['newest_first', 'oldest_first']).optional().describe('Default: newest_first'),
          customerEmail: z.string().optional().describe('Full or partial email address'),
        }),
        read: async ({ sort = 'newest_first', ...filter }) => {
          const page = await store.listOrders({ ...filter, oldestFirst: sort === 'oldest_first', limit: MAX_LISTED_ORDERS });
          return { totalMatches: page.pagination.totalItems, sort, orders: page.data.map(summarize) };
        },
      },
      logger,
    ),

    defineWriteTool(
      {
        name: 'update_order_status',
        description:
          'Propose changing the status of one order, including cancelling it (status "cancelled"). Checks that the order exists and the change is allowed, then asks the administrator to confirm. For several orders, call it once for each order, in the same step.',
        parameters: z.object({
          orderNumber,
          status: z.enum(ORDER_STATUSES).describe('The new status'),
          reason: z.string().optional().describe('Only if the administrator gave a reason'),
        }),
        plan: async (input) => {
          const order = await requireOrder(store, input.orderNumber);
          assertTransition(order, input.status);
          const isCancellation = input.status === 'cancelled';
          const reason = input.reason?.trim() || undefined;
          return {
            title: isCancellation ? `Cancel order ${order.orderNumber}` : `Update order ${order.orderNumber}`,
            context: `${order.customerEmail}, ${formatPrice(order.grandTotal)}, placed ${dateOf(order)}`,
            changes: [
              { field: 'Status', from: humanize(order.status), to: humanize(input.status) },
              ...(reason ? [{ field: 'Reason', from: 'none', to: reason }] : []),
            ],
            warnings: statusWarnings(order, input.status),
            apply: async () => {
              if (isCancellation) await store.cancelOrder(order.id, { restockItems: restocksOnCancel(order), reason });
              else await store.updateOrderStatus(order.id, input.status, reason);
              return `Done. Order ${order.orderNumber} is now ${humanize(input.status)} (was ${humanize(order.status)}).`;
            },
          };
        },
      },
      logger,
    ),
  ];
}

/**
 * Finds an order by any accepted spelling of its number. Throws `ORDER_NOT_FOUND` if there is none.
 */
async function requireOrder(store: IOrderStore, input: string): Promise<IOrder> {
  const number = normalizeOrderNumber(input);
  const order = await store.findOrder(number);
  if (!order) throw new RuleViolation('ORDER_NOT_FOUND', `I could not find order ${number}.`);
  return order;
}

/**
 * Warnings shown on the card for a status change: that a cancellation is final, whether items
 * return to stock, that a paid order gets no refund, or that an order ships unpaid.
 */
function statusWarnings(order: IOrder, next: OrderStatus): string[] {
  if (next === 'cancelled') {
    const stock = restocksOnCancel(order)
      ? 'Unshipped items go back into stock.'
      : `The order is already ${humanize(order.status)}, so no items go back into stock. Adjust the stock by hand if needed.`;
    const warnings = [`This cannot be undone. ${stock}`];
    if (order.paymentStatus === 'paid') warnings.push('The customer has paid. Cancelling does not issue a refund.');
    return warnings;
  }
  const isShipping = next === 'shipped' || next === 'partially_shipped';
  return isShipping && order.paymentStatus !== 'paid' ? [`Payment is still ${humanize(order.paymentStatus)}.`] : [];
}

/** The date an order was placed, as YYYY-MM-DD. */
function dateOf(order: IOrder): string {
  return order.createdAt.slice(0, 10);
}

/** Only what the model needs: full orders waste context and expose customer addresses. */
function summarize(order: IOrder) {
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    customerEmail: order.customerEmail,
    total: formatPrice(order.grandTotal),
    placedOn: dateOf(order),
    items: order.lineItems.map(({ quantity, name, variantName, sku }) =>
      `${quantity} x ${name}${variantName ? ` (${variantName})` : ''} [${sku}]`,
    ),
  };
}
