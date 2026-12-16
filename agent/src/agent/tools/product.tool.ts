import { z } from 'zod';
import { RuleViolation } from '../../domain/models/errors.model.js';
import { findProduct, findVariantBySku } from '../../domain/services/product-lookup.service.js';
import { assertPrice, formatPrice, normalizeDescription, priceWarnings } from '../../domain/rules/product.rules.js';
import type { Logger } from '../../logger.js';
import type { StoreClient } from '../../store/services/store-client.service.js';
import type { IProduct } from '../../store/models/store.model.js';
import { defineReadTool, defineWriteTool } from '../utils/define-tool.util.js';

const MAX_LISTED_PRODUCTS = 20;

export function createProductTools(store: StoreClient, logger: Logger) {
  return [
    defineReadTool(
      {
        name: 'find_products',
        description:
          'Search products by name, description or SKU. Returns each variant with its SKU and price. Use an empty query to list everything.',
        parameters: z.object({ query: z.string().describe('One or two words, or a SKU') }),
        read: async ({ query }) => {
          const page = await store.searchProducts(query.trim(), MAX_LISTED_PRODUCTS);
          return { totalMatches: page.pagination.totalItems, products: page.data.map(summarize) };
        },
      },
      logger,
    ),

    defineWriteTool(
      {
        name: 'update_product_price',
        description:
          'Propose a new price for one product variant, identified by its exact SKU. Validates the price, then asks the administrator to confirm. If you only know the product name, call find_products first.',
        parameters: z.object({
          sku: z.string().describe('Exact variant SKU, for example HP-BLK-001'),
          price: z.number().describe('New price in dollars, exactly as the administrator stated it, for example 49.99'),
        }),
        plan: async ({ sku, price }) => {
          assertPrice(price);
          const { product, variant } = await findVariantBySku(store, sku);
          if (variant.price === price) {
            throw new RuleViolation('NO_CHANGE', `${variant.sku} already costs ${formatPrice(price)}.`);
          }
          const name = `${product.name} (${variant.name})`;
          return {
            title: `Update price of ${name}, ${variant.sku}`,
            changes: [{ field: 'Price', from: formatPrice(variant.price), to: formatPrice(price) }],
            warnings: priceWarnings(variant.price, price),
            apply: async () => {
              await store.updateVariant(product.id, variant.id, { price });
              return `Done. ${name} now costs ${formatPrice(price)} (was ${formatPrice(variant.price)}).`;
            },
          };
        },
      },
      logger,
    ),

    defineWriteTool(
      {
        name: 'update_product_description',
        description:
          'Propose a new description for one product, which applies to all of its variants. Asks the administrator to confirm.',
        parameters: z.object({
          product: z.string().describe('Product name or SKU'),
          description: z.string().describe('The complete new description'),
        }),
        plan: async (input) => {
          const description = normalizeDescription(input.description);
          const product = await findProduct(store, input.product);
          if (product.description === description) {
            throw new RuleViolation('NO_CHANGE', `${product.name} already has that description.`);
          }
          return {
            title: `Update description of ${product.name}`,
            changes: [{ field: 'Description', from: product.description, to: description }],
            apply: async () => {
              await store.updateProduct(product.id, { description });
              return `Done. The description of ${product.name} has been updated.`;
            },
          };
        },
      },
      logger,
    ),
  ];
}

function summarize({ name, description, status, variants }: IProduct) {
  return {
    name,
    description,
    status,
    variants: variants.map((variant) => ({
      sku: variant.sku,
      name: variant.name,
      price: formatPrice(variant.price),
    })),
  };
}
