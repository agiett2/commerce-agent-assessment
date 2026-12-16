import type { StoreClient } from '../../store/services/store-client.service.js';
import type { IProduct, IProductVariant } from '../../store/models/store.model.js';
import { RuleViolation } from '../models/errors.model.js';

const MAX_CANDIDATES = 10;

/** Prices live on variants, and only a SKU identifies a variant unambiguously. */
export async function findVariantBySku(
  store: StoreClient,
  sku: string,
): Promise<{ product: IProduct; variant: IProductVariant }> {
  const { data: products } = await store.searchProducts(sku.trim(), MAX_CANDIDATES);
  for (const product of products) {
    const variant = product.variants.find((candidate) => equalsIgnoreCase(candidate.sku, sku));
    if (variant) return { product, variant };
  }
  throw new RuleViolation('SKU_NOT_FOUND', `No product has the SKU "${sku}".`);
}

/** Resolves a SKU or product name, refusing to guess when several products match. */
export async function findProduct(store: StoreClient, skuOrName: string): Promise<IProduct> {
  const { data: products } = await store.searchProducts(skuOrName.trim(), MAX_CANDIDATES);

  const exact = products.filter(
    (product) =>
      equalsIgnoreCase(product.name, skuOrName) ||
      product.variants.some((variant) => equalsIgnoreCase(variant.sku, skuOrName)),
  );
  const matches = exact.length > 0 ? exact : products;

  if (matches.length === 0) {
    throw new RuleViolation('PRODUCT_NOT_FOUND', `No product matches "${skuOrName}".`);
  }
  if (matches.length > 1) {
    const names = matches.map((product) => product.name).join(', ');
    throw new RuleViolation('AMBIGUOUS_PRODUCT', `"${skuOrName}" matches several products: ${names}. Which one?`);
  }
  return matches[0]!;
}

function equalsIgnoreCase(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
