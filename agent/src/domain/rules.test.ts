import { describe, expect, it } from 'vitest';
import { buildOrder, buildProduct, FakeStore } from '../testing/fake-store.js';
import { allowedNextStatuses, assertTransition, normalizeOrderNumber, restocksOnCancel } from './rules/order.rules.js';
import { findProduct, findVariantBySku } from './services/product-lookup.service.js';
import { assertPrice, normalizeDescription, priceAfter, priceWarnings } from './rules/product.rules.js';

describe('order rules', () => {
  it('allows the lifecycle from the assignment: pending to shipped to cancelled', () => {
    expect(() => assertTransition(buildOrder({ status: 'pending' }), 'shipped')).not.toThrow();
    expect(() => assertTransition(buildOrder({ status: 'shipped' }), 'cancelled')).not.toThrow();
  });

  it.each(['completed', 'cancelled', 'refunded', 'partially_refunded'] as const)('treats %s as final', (status) => {
    expect(allowedNextStatuses(status)).toEqual([]);
    expect(() => assertTransition(buildOrder({ status }), 'pending')).toThrow('status is final');
  });

  it('lists the alternatives when a transition is not allowed', () => {
    expect(() => assertTransition(buildOrder({ status: 'shipped' }), 'pending')).toThrow(
      'is shipped and cannot become pending. It can move to: delivered, cancelled.',
    );
  });

  it('points out when the order already has the status', () => {
    expect(() => assertTransition(buildOrder({ status: 'cancelled' }), 'cancelled')).toThrow('already cancelled');
  });

  it.each([
    ['pending', 'unfulfilled', true],
    ['shipped', 'unfulfilled', false],
    ['shipped', 'fulfilled', false],
    ['partially_shipped', 'unfulfilled', false],
    ['partially_shipped', 'partially_fulfilled', true],
  ] as const)('for a cancelled %s order that is %s, restocking is %s', (status, fulfillmentStatus, expected) => {
    expect(restocksOnCancel(buildOrder({ status, fulfillmentStatus }))).toBe(expected);
  });

  it.each(['ORD-1043', 'ord-1043', 'ORD 1043', '#1043', ' 1043 '])('understands %j as an order number', (input) => {
    expect(normalizeOrderNumber(input)).toBe('ORD-1043');
  });

  it.each(['', 'ORD-', 'the last one', '../admin'])('rejects %j as an order number', (input) => {
    expect(() => normalizeOrderNumber(input)).toThrow('not an order number');
  });
});

describe('price rules', () => {
  it.each([0, 0.1, 19.99, 49.99, 1_000_000])('accepts %d', (price) => {
    expect(() => assertPrice(price)).not.toThrow();
  });

  it.each([-0.01, Number.NaN, Number.POSITIVE_INFINITY, 9.999, 1_000_001])('rejects %d', (price) => {
    expect(() => assertPrice(price)).toThrow();
  });

  it.each([
    [40, 'set_to', 49.99, 'dollars', 49.99],
    [319.99, 'increase_by', 15, 'percent', 367.99],
    [50, 'decrease_by', 10, 'percent', 45],
    [149.99, 'increase_by', 12.5, 'dollars', 162.49],
    [0.3, 'decrease_by', 0.1, 'dollars', 0.2],
    [10, 'decrease_by', 12, 'dollars', -2],
  ] as const)('a price of %d, %s %d %s, becomes %d', (current, change, value, unit, expected) => {
    expect(priceAfter(current, { change, value, unit })).toBe(expected);
  });

  it.each([0, Number.NaN])('rejects a difference of %d', (value) => {
    expect(() => priceAfter(10, { change: 'decrease_by', value, unit: 'dollars' })).toThrow('greater than zero');
  });

  it.each([
    ['set_to', 'dollars', '$5.00'],
    ['decrease_by', 'dollars', '$5.00'],
    ['increase_by', 'percent', '5%'],
  ] as const)('rejects %s -5 %s and suggests what may have been meant', (change, unit, discount) => {
    expect(() => priceAfter(40, { change, value: -5, unit })).toThrow(
      `cannot be negative. To take ${discount} off instead, ask`,
    );
  });

  it('rejects setting a price to a percentage', () => {
    expect(() => priceAfter(10, { change: 'set_to', value: 50, unit: 'percent' })).toThrow('not set to one');
  });

  it('warns about free items and large changes only', () => {
    expect(priceWarnings(40, 0)).toEqual(['This makes the item free.']);
    expect(priceWarnings(49.99, 4999)).toEqual([expect.stringContaining('% higher')]);
    expect(priceWarnings(40, 10)).toEqual(['This is 75% lower than the current price.']);
    expect(priceWarnings(40, 49.99)).toEqual([]);
  });
});

describe('description rules', () => {
  it('trims, and rejects empty or oversized text', () => {
    expect(normalizeDescription('  Nice  ')).toBe('Nice');
    expect(() => normalizeDescription('   ')).toThrow('empty');
    expect(() => normalizeDescription('x'.repeat(2_001))).toThrow('exceed');
  });
});

describe('product lookup', () => {
  it('matches a SKU exactly, ignoring case, even when others share its prefix', async () => {
    const { variant } = await findVariantBySku(new FakeStore(), 'sku-001');
    expect(variant.id).toBe('variant-1');
  });

  it('prefers an exact name over partial matches and refuses to guess between partial ones', async () => {
    const store = new FakeStore([], [buildProduct(), buildProduct({ id: 'p2', name: 'Headphones Pro', variants: [] })]);
    expect((await findProduct(store, 'headphones')).id).toBe('product-1');
    await expect(findProduct(store, 'headphone')).rejects.toThrow('Headphones, Headphones Pro. Which one?');
    await expect(findProduct(store, 'toaster')).rejects.toThrow('No product matches');
  });
});
