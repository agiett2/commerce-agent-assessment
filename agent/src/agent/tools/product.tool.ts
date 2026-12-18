import { z } from 'zod';
import { RuleViolation } from '../../domain/models/errors.model.js';
import { findProduct, findVariantBySku } from '../../domain/services/product-lookup.service.js';
import { assertPrice, formatPrice, normalizeDescription, priceAfter, priceWarnings } from '../../domain/rules/product.rules.js';
import { settlePriceChange } from '../../domain/rules/price-request.rules.js';
import { assertVariantWasChosen } from '../../domain/rules/variant-choice.rules.js';
import type { Logger } from '../../logger.js';
import type { IProductStore } from '../../domain/models/store-port.model.js';
import type { IProduct } from '../../domain/models/store.model.js';
import { defineReadTool, defineWriteTool } from '../utils/define-tool.util.js';
import { numberArgument } from '../utils/number-argument.util.js';

const MAX_LISTED_PRODUCTS = 20;

/**
 * The product tools the model can call: search products, and propose a new variant price or product
 * description.
 */
export function createProductTools(store: IProductStore, logger: Logger) {
  return [
    defineReadTool(
      {
        name: 'find_products',
        description:
          'Search products by name, description or SKU. Returns each variant with its SKU and price. Use an empty query to list everything.',
        parameters: z.object({ query: z.string().optional().describe('One or two words, or a SKU. Empty for everything') }),
        read: async ({ query = '' }) => {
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
          'Propose a new price for one product variant, identified by its exact SKU: either the price itself ("to $50") or a difference ("$5 off", "up 10%"). Calculates and validates the new price, then asks the administrator to confirm. If you only know the product name, call find_products first.',
        parameters: z.object({
          sku: z
            .string()
            .describe('Exact variant SKU, for example HP-BLK-001, from the administrator or find_products. Never a guess'),
          // Before `change`, so that the model copies a minus sign before it decides what the number means.
          value: numberArgument('The number exactly as the administrator stated it, including a minus sign, for example 49.99 or -2'),
          change: z
            .enum(['set_to', 'increase_by', 'decrease_by'])
            .describe('"to $8" and "to -2" are set_to, "up $8" and "8% more" are increase_by, "$8 off" and "down 8%" are decrease_by'),
          unit: z.enum(['dollars', 'percent']),
        }),
        settle: async ({ sku, ...proposed }, messages) => {
          const { product, variant } = await findVariantBySku(store, sku);
          const change = settlePriceChange(variant.price, proposed, messages);
          assertVariantWasChosen(product, variant, change.value, messages);
          return { sku, ...change };
        },
        plan: async ({ sku, ...change }) => {
          const { product, variant } = await findVariantBySku(store, sku);
          const price = priceAfter(variant.price, change);
          assertPrice(price);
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

/**
 * Only what the model needs about a product: name, description, status, and each variant with its
 * SKU and formatted price.
 */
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
