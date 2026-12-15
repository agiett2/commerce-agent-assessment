/** The subset of the store API's resources that the agent reads. */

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
  paymentStatus: string;
  fulfillmentStatus: string;
  customerEmail: string;
  lineItems: { sku: string; name: string; variantName?: string; quantity: number }[];
  grandTotal: number;
  createdAt: string;
}

export interface ProductVariant {
  id: string;
  sku: string;
  name: string;
  price: number;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  status: string;
  variants: ProductVariant[];
}

export interface Page<T> {
  data: T[];
  pagination: { totalItems: number };
}
