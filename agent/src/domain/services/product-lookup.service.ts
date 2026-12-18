import { RuleViolation } from '../models/errors.model.js';
import type { IProductSearch } from '../models/store-port.model.js';
import type { IProduct, IProductVariant } from '../models/store.model.js';

const MAX_CANDIDATES = 10;

/**
 * Finds the variant with this SKU, ignoring case, and its product. Throws `SKU_NOT_FOUND` if there
 * is none. Prices live on variants, and only a SKU identifies a variant unambiguously.
 */
export async function findVariantBySku(
  store: IProductSearch,
  sku: string,
): Promise<{ product: IProduct; variant: IProductVariant }> {
  const { data: products } = await store.searchProducts(sku.trim(), MAX_CANDIDATES);
  for (const product of products) {
    const variant = product.variants.find((candidate) => equalsIgnoreCase(candidate.sku, sku));
    if (variant) return { product, variant };
  }
  throw new RuleViolation('SKU_NOT_FOUND', `No product has the SKU "${sku}".`);
}

/**
 * Finds one product by SKU or name. An exact match wins over a partial one. Throws
 * `PRODUCT_NOT_FOUND` if nothing matches, and `AMBIGUOUS_PRODUCT` rather than guess when several do.
 */
export async function findProduct(store: IProductSearch, skuOrName: string): Promise<IProduct> {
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

/** Whether two strings are equal, ignoring case and surrounding spaces. */
function equalsIgnoreCase(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
