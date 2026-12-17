import type { IStore } from '../domain/models/store-port.model.js';
import type { IOrder, OrderStatus, IPage, IProduct, IProductVariant } from '../domain/models/store.model.js';

/** In-memory store that is as permissive as the real API: it accepts any status and any price. */
export class FakeStore implements IStore {
  readonly writes: string[] = [];
  failNextWriteWith?: Error;

  constructor(
    readonly orders: IOrder[] = [buildOrder()],
    readonly products: IProduct[] = [buildProduct()],
  ) {}

  async findOrder(orderNumber: string): Promise<IOrder | undefined> {
    return structuredClone(this.orders.find((order) => order.orderNumber === orderNumber));
  }

  async listOrders(filter: { status?: OrderStatus }): Promise<IPage<IOrder>> {
    return page(this.orders.filter((order) => !filter.status || order.status === filter.status));
  }

  async updateOrderStatus(orderId: string, status: OrderStatus, reason?: string): Promise<IOrder> {
    this.recordWrite(`status ${orderId} ${status}${reason ? `: ${reason}` : ''}`);
    return Object.assign(this.orders.find(({ id }) => id === orderId)!, { status });
  }

  async cancelOrder(
    orderId: string,
    { restockItems, reason }: { restockItems: boolean; reason?: string },
  ): Promise<IOrder> {
    this.recordWrite(`cancel ${orderId}${restockItems ? ' and restock' : ''}${reason ? `: ${reason}` : ''}`);
    return Object.assign(this.orders.find(({ id }) => id === orderId)!, { status: 'cancelled' });
  }

  async searchProducts(search: string): Promise<IPage<IProduct>> {
    const term = search.toLowerCase();
    return page(
      this.products.filter(
        ({ name, variants }) =>
          name.toLowerCase().includes(term) || variants.some(({ sku }) => sku.toLowerCase().includes(term)),
      ),
    );
  }

  async updateProduct(productId: string, changes: { description: string }): Promise<IProduct> {
    this.recordWrite(`description ${productId}`);
    return Object.assign(this.products.find(({ id }) => id === productId)!, changes);
  }

  async updateVariant(_: string, variantId: string, changes: { price: number }): Promise<IProductVariant> {
    this.recordWrite(`price ${variantId} ${changes.price}`);
    const variants = this.products.flatMap((product) => product.variants);
    return Object.assign(variants.find(({ id }) => id === variantId)!, changes);
  }

  private recordWrite(description: string): void {
    const error = this.failNextWriteWith;
    this.failNextWriteWith = undefined;
    if (error) throw error;
    this.writes.push(description);
  }
}

export function buildOrder(overrides: Partial<IOrder> = {}): IOrder {
  return {
    id: 'order-1',
    orderNumber: 'ORD-1001',
    status: 'pending',
    paymentStatus: 'paid',
    fulfillmentStatus: 'unfulfilled',
    customerEmail: 'jane@example.com',
    lineItems: [{ sku: 'SKU-001', name: 'Headphones', variantName: 'Black', quantity: 1 }],
    grandTotal: 99,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function buildProduct(overrides: Partial<IProduct> = {}): IProduct {
  return {
    id: 'product-1',
    name: 'Headphones',
    description: 'Old description',
    status: 'active',
    variants: [
      { id: 'variant-1', sku: 'SKU-001', name: 'Black', price: 40 },
      { id: 'variant-10', sku: 'SKU-0010', name: 'White', price: 45 },
    ],
    ...overrides,
  };
}

function page<T>(data: T[]): IPage<T> {
  return { data: structuredClone(data), pagination: { totalItems: data.length } };
}
