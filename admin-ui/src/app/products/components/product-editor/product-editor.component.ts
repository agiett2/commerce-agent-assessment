import { afterNextRender, Component, type ElementRef, inject, input, type OnInit, output, signal, viewChild } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { defaultVariant, type IProduct } from '../../../store/models/store.model';
import { describeError, StoreService } from '../../../store/services/store.service';

/** A text field that starts empty. */
const text = () => new FormControl('', { nonNullable: true });
/** A required price field that cannot be negative. */
const price = (value: number) =>
  new FormControl(value, { nonNullable: true, validators: [Validators.required, Validators.min(0)] });

/**
 * A dialog for editing a product's details and the price of each variant. Opens when shown, and
 * emits `closed` when it closes.
 */
@Component({
  selector: 'app-product-editor',
  imports: [ReactiveFormsModule],
  template: `
    <dialog #dialog aria-labelledby="editor-title" (close)="closed.emit()">
      <form [formGroup]="form" (ngSubmit)="save()">
        <h2 id="editor-title">Edit Product</h2>
        <label>Name <input class="field" formControlName="name" /></label>
        <label>Description <textarea class="field" rows="4" formControlName="description"></textarea></label>
        <label>Short Description <input class="field" formControlName="shortDescription" /></label>
        <label>
          Status
          <select class="field" formControlName="status">
            <option value="active">Active</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
            <option value="discontinued">Discontinued</option>
          </select>
        </label>
        <table formArrayName="prices">
          <caption>Variants</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">SKU</th>
              <th scope="col">Price ($)</th>
            </tr>
          </thead>
          <tbody>
            @for (variant of product().variants; track variant.id) {
              <tr>
                <td>
                  {{ variant.name }}
                  @if (variant === defaultVariant(product())) {
                    <span class="default">Default</span>
                  }
                </td>
                <td class="sku">{{ variant.sku }}</td>
                <td>
                  <input
                    class="field"
                    type="number"
                    step="0.01"
                    min="0"
                    [attr.aria-label]="'Price of ' + variant.sku"
                    [formControlName]="$index"
                  />
                </td>
              </tr>
            }
          </tbody>
        </table>
        <label>Vendor <input class="field" formControlName="vendor" /></label>
        <label>Brand <input class="field" formControlName="brand" /></label>
        <label>Tags (comma-separated) <input class="field" formControlName="tags" /></label>
        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }
        <div class="actions">
          <button type="button" class="btn" (click)="dialog.close()">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="form.invalid || saving()">Save Changes</button>
        </div>
      </form>
    </dialog>
  `,
  styleUrl: './product-editor.component.css',
})
export class ProductEditor implements OnInit {
  readonly product = input.required<IProduct>();
  readonly closed = output<void>();

  private readonly _store = inject(StoreService);
  private readonly _dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly defaultVariant = defaultVariant;
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: Validators.required }),
    description: text(),
    shortDescription: text(),
    status: text(),
    /** One price per variant, in the order of `product().variants`. */
    prices: new FormArray<FormControl<number>>([]),
    vendor: text(),
    brand: text(),
    tags: text(),
  });

  /** Opens the dialog once it is rendered. */
  constructor() {
    afterNextRender(() => this._dialog().nativeElement.showModal());
  }

  /** Fills the form with the product's current values, one price field per variant. */
  ngOnInit(): void {
    const product = this.product();
    for (const variant of product.variants) this.form.controls.prices.push(price(variant.price));
    const { name, description, shortDescription, status, vendor, brand, tags } = product;
    this.form.patchValue({ name, description, shortDescription, status, vendor, brand, tags: tags.join(', ') });
  }

  /**
   * Saves the product details, then each price that changed. Closes the dialog on success, shows
   * the error otherwise, and reloads the store data either way.
   */
  protected async save(): Promise<void> {
    if (this.form.invalid) return;
    const { prices, tags, ...changes } = this.form.getRawValue();
    const product = this.product();

    this.saving.set(true);
    this.error.set('');
    try {
      await this._store.updateProduct(product.id, {
        ...changes,
        tags: tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      });
      // One at a time: each request rewrites the whole product, so parallel ones could undo each other.
      for (const [index, variant] of product.variants.entries()) {
        if (prices[index] !== variant.price) await this._store.updatePrice(product.id, variant.id, prices[index]);
      }
      this._dialog().nativeElement.close();
    } catch (error) {
      this.error.set(`Failed to update product. ${describeError(error)}`);
    } finally {
      this.saving.set(false);
      this._store.reload();
    }
  }
}
