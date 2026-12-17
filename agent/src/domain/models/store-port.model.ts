import type { IOrder, IPage, IProduct, IProductVariant, OrderStatus } from './store.model.js';

/**
 * What the agent needs from a store. The rules and tools depend on these interfaces, and each asks only
 * for the part it uses. Implementations report failures as StoreApiError or StoreUnavailableError.
 */

export interface IOrderFilter {
  status?: OrderStatus;
  customerEmail?: string;
  /** Default: newest first. */
  oldestFirst?: boolean;
  limit: number;
}

export interface IOrderStore {
  findOrder(orderNumber: string): Promise<IOrder | undefined>;
  listOrders(filter: IOrderFilter): Promise<IPage<IOrder>>;
  /** Not for cancelling: only {@link cancelOrder} can return items to stock. */
  updateOrderStatus(orderId: string, status: OrderStatus, reason?: string): Promise<IOrder>;
  cancelOrder(orderId: string, options: { restockItems: boolean; reason?: string }): Promise<IOrder>;
}

export interface IProductSearch {
  /** Matches name, description and SKU. */
  searchProducts(search: string, limit: number): Promise<IPage<IProduct>>;
}

export interface IProductStore extends IProductSearch {
  updateProduct(productId: string, changes: { description: string }): Promise<IProduct>;
  updateVariant(productId: string, variantId: string, changes: { price: number }): Promise<IProductVariant>;
}

export interface IStore extends IOrderStore, IProductStore {}
