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
  /** The order with this number, such as "ORD-1043", or undefined if there is none. */
  findOrder(orderNumber: string): Promise<IOrder | undefined>;
  /** One page of orders matching the filter, with the total number of matches. */
  listOrders(filter: IOrderFilter): Promise<IPage<IOrder>>;
  /** Not for cancelling: only {@link cancelOrder} can return items to stock. */
  updateOrderStatus(orderId: string, status: OrderStatus, reason?: string): Promise<IOrder>;
  /** Cancels an order, returning its items to stock if `restockItems` is set. */
  cancelOrder(orderId: string, options: { restockItems: boolean; reason?: string }): Promise<IOrder>;
}

export interface IProductSearch {
  /** Matches name, description and SKU. */
  searchProducts(search: string, limit: number): Promise<IPage<IProduct>>;
}

export interface IProductStore extends IProductSearch {
  /** Replaces a product's description and returns the updated product. */
  updateProduct(productId: string, changes: { description: string }): Promise<IProduct>;
  /** Sets a variant's price and returns the updated variant. */
  updateVariant(productId: string, variantId: string, changes: { price: number }): Promise<IProductVariant>;
}

export interface IStore extends IOrderStore, IProductStore {}
