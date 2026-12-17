import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { IProduct } from '../../../store/models/store.model';
import { StoreService } from '../../../store/services/store.service';
import { ProductsPanel } from './products-panel.component';

const PRODUCT: IProduct = {
  id: 'product-1',
  name: 'Headphones',
  description: 'Wireless',
  status: 'active',
  tags: ['audio'],
  variants: [
    { id: 'white', sku: 'HP-WHT', name: 'White', price: 45, isDefault: false },
    { id: 'black', sku: 'HP-BLK', name: 'Black', price: 40, isDefault: true },
  ],
};

describe('ProductsPanel', () => {
  const store = {
    products: {
      value: signal([PRODUCT]),
      hasValue: () => true,
      error: () => undefined,
      reload: vi.fn(),
    },
    productSearch: signal(''),
    reload: vi.fn(),
    updateProduct: vi.fn(async () => {}),
    updatePrice: vi.fn(async () => {}),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: StoreService, useValue: store }] });
  });

  async function setUp() {
    const fixture = TestBed.createComponent(ProductsPanel);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const openEditor = async () => {
      element.querySelector<HTMLButtonElement>('[aria-label="Edit Headphones"]')!.click();
      await fixture.whenStable();
    };
    const priceOf = (sku: string) =>
      element.querySelector<HTMLInputElement>(`[aria-label="Price of ${sku}"]`)!;
    const enterPrice = async (sku: string, value: string) => {
      priceOf(sku).value = value;
      priceOf(sku).dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    const saveButton = () => element.querySelector<HTMLButtonElement>('[type="submit"]')!;
    return { element, openEditor, priceOf, enterPrice, saveButton };
  }

  it('shows the SKU that belongs to the price on the card', async () => {
    const { element } = await setUp();
    const details = [...element.querySelectorAll('.card dd')].map((value) => value.textContent);
    expect(details).toEqual(['HP-BLK', 'active', '$40.00', '2']);
  });

  it('lists every variant with its SKU and price when editing', async () => {
    const { element, openEditor, priceOf } = await setUp();
    await openEditor();
    const rows = [...element.querySelectorAll('tbody tr')].map((row) => row.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('HP-WHT');
    expect(rows[0]).not.toContain('Default');
    expect(rows[1]).toContain('HP-BLK');
    expect(rows[1]).toContain('Default');
    expect([priceOf('HP-WHT').value, priceOf('HP-BLK').value]).toEqual(['45', '40']);
  });

  it('saves only the prices that changed', async () => {
    const { openEditor, enterPrice, saveButton } = await setUp();
    await openEditor();
    await enterPrice('HP-WHT', '39.5');
    saveButton().click();
    await vi.waitFor(() => expect(store.reload).toHaveBeenCalled());
    expect(store.updateProduct).toHaveBeenCalledWith(
      'product-1',
      expect.objectContaining({ name: 'Headphones', tags: ['audio'] }),
    );
    expect(store.updatePrice).toHaveBeenCalledExactlyOnceWith('product-1', 'white', 39.5);
  });

  it.each(['', '-1'])('does not accept %j as a price', async (value) => {
    const { openEditor, enterPrice, saveButton } = await setUp();
    await openEditor();
    await enterPrice('HP-BLK', value);
    expect(saveButton().disabled).toBe(true);
  });
});
