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

export interface Order {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  customerEmail: string;
  createdAt: string;
  lineItems: unknown[];
  grandTotal: number;
}

export interface ProductVariant {
  id: string;
  price: number;
  isDefault: boolean;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  shortDescription?: string;
  status: string;
  vendor?: string;
  brand?: string;
  tags: string[];
  variants: ProductVariant[];
}

export type ProductChanges = Partial<Omit<Product, 'id' | 'variants'>>;

export function defaultVariant(product: Product): ProductVariant | undefined {
  return product.variants.find((variant) => variant.isDefault) ?? product.variants[0];
}
