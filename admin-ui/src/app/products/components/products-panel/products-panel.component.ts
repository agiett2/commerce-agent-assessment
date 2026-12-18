import { CurrencyPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { defaultVariant, type IProduct } from '../../../store/models/store.model';
import { describeError, StoreService } from '../../../store/services/store.service';
import { ProductEditor } from '../product-editor/product-editor.component';

const SEARCH_DELAY_MS = 250;

/**
 * The product list with search, showing each default variant, and the editor for the product being
 * edited.
 */
@Component({
  selector: 'app-products-panel',
  imports: [CurrencyPipe, ProductEditor],
  template: `
    <h2>Products</h2>
    <div class="controls">
      <input
        #search
        type="search"
        class="field"
        placeholder="Search products..."
        aria-label="Search products"
        (input)="searchFor(search.value)"
      />
      <button type="button" class="btn" (click)="products.reload()">Refresh</button>
    </div>
    @if (products.hasValue()) {
      <div class="list">
        @for (product of products.value(); track product.id) {
          <article class="card">
            <div>
              <div class="name">{{ product.name }}</div>
              <dl class="details">
                <dt>SKU:</dt>
                <dd>{{ defaultVariant(product)?.sku ?? 'none' }}</dd>
                <dt>Status:</dt>
                <dd>{{ product.status }}</dd>
                <dt>Price:</dt>
                <dd>{{ defaultVariant(product)?.price ?? 0 | currency }}</dd>
                <dt>Variants:</dt>
                <dd>{{ product.variants.length }}</dd>
              </dl>
            </div>
            <button type="button" class="btn" [attr.aria-label]="'Edit ' + product.name" (click)="editing.set(product)">
              Edit
            </button>
          </article>
        } @empty {
          <p class="notice">No products found</p>
        }
      </div>
    } @else if (products.error()) {
      <p class="error" role="alert">Failed to load products. {{ describeError(products.error()) }}</p>
    } @else {
      <p class="notice">Loading products...</p>
    }
    @if (editing(); as product) {
      <app-product-editor [product]="product" (closed)="editing.set(undefined)" />
    }
  `,
  styleUrl: './products-panel.component.css',
})
export class ProductsPanel {
  private readonly _store = inject(StoreService);
  private _searchTimer?: ReturnType<typeof setTimeout>;

  protected readonly describeError = describeError;
  protected readonly defaultVariant = defaultVariant;
  protected readonly products = this._store.products;
  protected readonly editing = signal<IProduct | undefined>(undefined);

  /**
   * Searches for the term once typing pauses for 250 ms, so not every keystroke sends a request.
   */
  protected searchFor(term: string): void {
    clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => this._store.productSearch.set(term.trim()), SEARCH_DELAY_MS);
  }
}
