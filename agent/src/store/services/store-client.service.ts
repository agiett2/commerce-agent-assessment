import { StoreApiError, StoreUnavailableError } from '../../domain/models/errors.model.js';
import type { IOrderFilter, IStore } from '../../domain/models/store-port.model.js';
import type { IOrder, OrderStatus, IPage, IProduct, IProductVariant } from '../../domain/models/store.model.js';

interface IApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: { message?: string } };
}

export interface IStoreClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  readAttempts?: number;
}

/** Typed wrapper around the store's REST API. Knows HTTP, not business rules. */
export class StoreClient implements IStore {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly readAttempts: number;

  constructor({ baseUrl, timeoutMs = 5_000, readAttempts = 3 }: IStoreClientOptions) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
    this.readAttempts = readAttempts;
  }

  /** The order with this number, or undefined when the API answers 404. */
  async findOrder(orderNumber: string): Promise<IOrder | undefined> {
    try {
      return await this.get<IOrder>(`/api/orders/number/${encodeURIComponent(orderNumber)}`);
    } catch (error) {
      if (error instanceof StoreApiError && error.status === 404) return undefined;
      throw error;
    }
  }

  /** One page of orders matching the filter, sorted by creation date. */
  listOrders({ oldestFirst = false, ...filter }: IOrderFilter): Promise<IPage<IOrder>> {
    return this.get('/api/orders', { ...filter, sortBy: 'createdAt', sortOrder: oldestFirst ? 'asc' : 'desc' });
  }

  /** Sets an order's status. Not for cancelling, which has its own endpoint. */
  updateOrderStatus(orderId: string, status: OrderStatus, reason?: string): Promise<IOrder> {
    return this.write('POST', `/api/orders/${orderId}/status`, { status, reason });
  }

  /** Cancels an order, returning its items to stock if `restockItems` is set. */
  cancelOrder(orderId: string, { restockItems, reason }: { restockItems: boolean; reason?: string }): Promise<IOrder> {
    return this.write('POST', `/api/orders/${orderId}/cancel`, { restockItems, reason });
  }

  /** One page of products whose name, description or SKU matches, sorted by name. */
  searchProducts(search: string, limit: number): Promise<IPage<IProduct>> {
    return this.get('/api/products', { search, limit, sortBy: 'name', sortOrder: 'asc' });
  }

  /** Replaces a product's description. */
  updateProduct(productId: string, changes: { description: string }): Promise<IProduct> {
    return this.write('PUT', `/api/products/${productId}`, changes);
  }

  /** Sets a variant's price. */
  updateVariant(productId: string, variantId: string, changes: { price: number }): Promise<IProductVariant> {
    return this.write('PUT', `/api/products/${productId}/variants/${variantId}`, changes);
  }

  /** Whether the store API's health check answers successfully in time. */
  async isHealthy(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(this.timeoutMs) });
      return response.ok;
    } catch {
      return false;
    }
  }

  /**
   * Sends a GET with the defined query values. Retries when the store is unavailable, waiting
   * longer each time, up to `readAttempts` tries.
   */
  private async get<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const pathWithQuery = params.size > 0 ? `${path}?${params}` : path;

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.send<T>('GET', pathWithQuery);
      } catch (error) {
        if (!(error instanceof StoreUnavailableError) || attempt >= this.readAttempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
      }
    }
  }

  /** Writes are never retried: after a timeout we cannot tell whether the first attempt was applied. */
  private write<T>(method: 'POST' | 'PUT', path: string, body: unknown): Promise<T> {
    return this.send(method, path, body);
  }

  /**
   * Sends one request and returns the data of its response. Throws `StoreUnavailableError` for
   * network errors, timeouts and 5xx, and `StoreApiError` when the API refuses the request.
   */
  private async send<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    let envelope: IApiEnvelope<T>;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          // The API serves live rather than seed data to requests that come from the admin page.
          referer: `${this.baseUrl}/admin`,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      envelope = (await response.json()) as IApiEnvelope<T>;
    } catch (error) {
      throw new StoreUnavailableError(error);
    }

    if (response.status >= 500) throw new StoreUnavailableError(envelope.error);
    if (!response.ok || !envelope.success) {
      const { code = 'UNKNOWN', message = `HTTP ${response.status}`, details } = envelope.error ?? {};
      throw new StoreApiError(response.status, code, details?.message ?? message);
    }
    return envelope.data as T;
  }
}
