import { z } from 'zod';
import { RuleViolation } from '../domain/errors.js';
import { allowedNextStatuses, assertTransition, humanize, normalizeOrderNumber } from '../domain/order-rules.js';
import { formatPrice } from '../domain/product-rules.js';
import type { Logger } from '../logger.js';
import type { StoreClient } from '../store/store-client.js';
import { type Order, ORDER_STATUSES, type OrderStatus } from '../store/types.js';
import { defineReadTool, defineWriteTool } from './define-tool.js';

const MAX_LISTED_ORDERS = 20;
const orderNumber = z.string().describe('Order number, for example ORD-1043');

export function createOrderTools(store: StoreClient, logger: Logger) {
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
        description: `List the most recent orders (at most ${MAX_LISTED_ORDERS}), optionally filtered by status or customer email.`,
        parameters: z.object({
          status: z.enum(ORDER_STATUSES).optional(),
          customerEmail: z.string().optional().describe('Full or partial email address'),
        }),
        read: async (filter) => {
          const page = await store.listOrders({ ...filter, limit: MAX_LISTED_ORDERS });
          return { totalMatches: page.pagination.totalItems, orders: page.data.map(summarize) };
        },
      },
      logger,
    ),

    defineWriteTool(
      {
        name: 'update_order_status',
        description:
          'Propose changing the status of one order, including cancelling it (status "cancelled"). Checks that the order exists and the change is allowed, then asks the administrator to confirm.',
        parameters: z.object({
          orderNumber,
          status: z.enum(ORDER_STATUSES).describe('The new status'),
          reason: z.string().optional().describe('Only if the administrator gave a reason'),
        }),
        plan: async (input) => {
          const order = await requireOrder(store, input.orderNumber);
          assertTransition(order, input.status);
          const isCancellation = input.status === 'cancelled';
          return {
            title: isCancellation ? `Cancel order ${order.orderNumber}` : `Update order ${order.orderNumber}`,
            changes: [{ field: 'Status', from: humanize(order.status), to: humanize(input.status) }],
            warnings: statusWarnings(order, input.status),
            apply: async () => {
              if (isCancellation) await store.cancelOrder(order.id, input.reason);
              else await store.updateOrderStatus(order.id, input.status, input.reason);
              return `Done. Order ${order.orderNumber} is now ${humanize(input.status)} (was ${humanize(order.status)}).`;
            },
          };
        },
      },
      logger,
    ),
  ];
}

async function requireOrder(store: StoreClient, input: string): Promise<Order> {
  const number = normalizeOrderNumber(input);
  const order = await store.findOrder(number);
  if (!order) throw new RuleViolation('ORDER_NOT_FOUND', `I could not find order ${number}.`);
  return order;
}

function statusWarnings(order: Order, next: OrderStatus): string[] {
  if (next === 'cancelled') {
    const warnings = ['This cannot be undone. Unshipped items go back into stock.'];
    if (order.paymentStatus === 'paid') warnings.push('The customer has paid. Cancelling does not issue a refund.');
    return warnings;
  }
  const isShipping = next === 'shipped' || next === 'partially_shipped';
  return isShipping && order.paymentStatus !== 'paid' ? [`Payment is still ${humanize(order.paymentStatus)}.`] : [];
}

/** Only what the model needs: full orders waste context and expose customer addresses. */
function summarize(order: Order) {
  return {
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    customerEmail: order.customerEmail,
    total: formatPrice(order.grandTotal),
    createdAt: order.createdAt,
    items: order.lineItems.map(({ quantity, name, variantName, sku }) =>
      `${quantity} x ${name}${variantName ? ` (${variantName})` : ''} [${sku}]`,
    ),
  };
}
