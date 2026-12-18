import { HttpClient, HttpErrorResponse, httpResource } from '@angular/common/http';
import { inject, Service, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { IOrder, OrderStatus, IProduct, ProductChanges } from '../models/store.model';

interface IPage<T> {
  data: { data: T[] };
}

/** The items of a page from the store API, which wraps them as `{ data: { data } }`. */
const itemsOf = <T>(response: unknown): T[] => (response as IPage<T>).data.data;

/** Single source of store data, so the panels and the chat always show the same state. */
@Service()
export class StoreService {
  private readonly _http = inject(HttpClient);

  readonly productSearch = signal('');

  readonly orders = httpResource<IOrder[]>(
    () => ({ url: '/api/orders', params: { limit: 10, sortBy: 'createdAt', sortOrder: 'desc' } }),
    { parse: itemsOf<IOrder> },
  );

  readonly products = httpResource<IProduct[]>(
    () => ({
      url: '/api/products',
      params: { limit: 50, sortBy: 'name', sortOrder: 'asc', search: this.productSearch() },
    }),
    { parse: itemsOf<IProduct> },
  );

  /** Loads orders and products again, for example after the agent or a panel changed something. */
  reload(): void {
    this.orders.reload();
    this.products.reload();
  }

  /** Sets an order's status. */
  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<void> {
    await firstValueFrom(this._http.post(`/api/orders/${orderId}/status`, { status }));
  }

  /** Saves changes to a product's details. */
  async updateProduct(productId: string, changes: ProductChanges): Promise<void> {
    await firstValueFrom(this._http.put(`/api/products/${productId}`, changes));
  }

  /** Sets one variant's price. */
  async updatePrice(productId: string, variantId: string, price: number): Promise<void> {
    await firstValueFrom(this._http.put(`/api/products/${productId}/variants/${variantId}`, { price }));
  }
}

/**
 * A message for the administrator: the store API's own error message if it sent one, otherwise a
 * generic one.
 */
export function describeError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    return error.error?.error?.message ?? 'The store API did not respond.';
  }
  return 'Something went wrong.';
}
