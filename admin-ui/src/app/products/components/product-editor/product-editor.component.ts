import { afterNextRender, Component, type ElementRef, inject, input, type OnInit, output, signal, viewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { defaultVariant, type IProduct } from '../../../store/models/store.model';
import { describeError, StoreService } from '../../../store/services/store.service';

const text = () => new FormControl('', { nonNullable: true });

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
        <label>
          Price (Default Variant)
          <input class="field" type="number" step="0.01" min="0" formControlName="price" />
        </label>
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

  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: Validators.required }),
    description: text(),
    shortDescription: text(),
    status: text(),
    price: new FormControl(0, { nonNullable: true, validators: [Validators.required, Validators.min(0)] }),
    vendor: text(),
    brand: text(),
    tags: text(),
  });

  constructor() {
    afterNextRender(() => this._dialog().nativeElement.showModal());
  }

  ngOnInit(): void {
    const product = this.product();
    this.form.reset({ ...product, price: defaultVariant(product)?.price ?? 0, tags: product.tags.join(', ') });
  }

  protected async save(): Promise<void> {
    if (this.form.invalid) return;
    const { price, tags, ...changes } = this.form.getRawValue();
    const product = this.product();
    const variant = defaultVariant(product);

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
      if (variant && variant.price !== price) {
        await this._store.updatePrice(product.id, variant.id, price);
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
