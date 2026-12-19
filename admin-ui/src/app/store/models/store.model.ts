export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'on_hold',
  'shipped',
  'partially_shipped',
  'delivered',
  'completed',
  'cancelled',
  'refunded',
  'partially_refunded',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface IOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus?: string;
  customerEmail: string;
  billingAddress?: { firstName?: string; lastName?: string };
  createdAt: string;
  lineItems: unknown[];
  grandTotal: number;
}

export interface IProductVariant {
  id: string;
  sku: string;
  name: string;
  price: number;
  isDefault: boolean;
}

export interface IProduct {
  id: string;
  name: string;
  description: string;
  shortDescription?: string;
  status: string;
  vendor?: string;
  brand?: string;
  tags: string[];
  variants: IProductVariant[];
}

export type ProductChanges = Partial<Omit<IProduct, 'id' | 'variants'>>;

/** The variant marked as default, or the first one. Undefined for a product without variants. */
export function defaultVariant(product: IProduct): IProductVariant | undefined {
  return product.variants.find((variant) => variant.isDefault) ?? product.variants[0];
}
