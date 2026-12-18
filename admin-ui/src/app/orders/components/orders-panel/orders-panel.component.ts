import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { ORDER_STATUSES, type IOrder, type OrderStatus } from '../../../store/models/store.model';
import { describeError, StoreService } from '../../../store/services/store.service';

/** The most recent orders, each with a menu to change its status directly. */
@Component({
  selector: 'app-orders-panel',
  imports: [CurrencyPipe, DatePipe],
  template: `
    <h2>Recent Orders</h2>
    @if (updateError(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    }
    @if (orders.hasValue()) {
      @for (order of orders.value(); track order.id) {
        <article class="card">
          <div class="heading">
            <span class="number">{{ order.orderNumber }}</span>
            <select
              #statusSelect
              class="status {{ order.status }}"
              [attr.aria-label]="'Status of ' + order.orderNumber"
              (change)="updateStatus(order, statusSelect)"
            >
              @for (status of statuses; track status) {
                <option [value]="status" [selected]="status === order.status">{{ status }}</option>
              }
            </select>
          </div>
          <div class="details">
            <div>
              <strong>Customer:</strong> {{ order.customerEmail }}<br />
              <strong>Date:</strong> {{ order.createdAt | date: 'short' }}
            </div>
            <div>
              <strong>Items:</strong> {{ order.lineItems.length }} item(s)<br />
              <strong>Total:</strong> <span class="total">{{ order.grandTotal | currency }}</span>
            </div>
          </div>
        </article>
      } @empty {
        <p class="notice">No orders found</p>
      }
    } @else if (orders.error()) {
      <p class="error" role="alert">Failed to load orders. {{ describeError(orders.error()) }}</p>
    } @else {
      <p class="notice">Loading orders...</p>
    }
  `,
  styleUrl: './orders-panel.component.css',
})
export class OrdersPanel {
  private readonly _store = inject(StoreService);

  protected readonly statuses = ORDER_STATUSES;
  protected readonly describeError = describeError;
  protected readonly orders = this._store.orders;
  protected readonly updateError = signal('');

  /**
   * Saves the status chosen in the menu. On failure, puts the menu back and shows the error.
   * Reloads the store data either way.
   */
  protected async updateStatus(order: IOrder, select: HTMLSelectElement): Promise<void> {
    this.updateError.set('');
    try {
      await this._store.updateOrderStatus(order.id, select.value as OrderStatus);
    } catch (error) {
      select.value = order.status;
      this.updateError.set(`Failed to update ${order.orderNumber}. ${describeError(error)}`);
    }
    this._store.reload();
  }
}
