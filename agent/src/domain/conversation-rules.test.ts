import { describe, expect, it } from 'vitest';
import { buildProduct } from '../testing/fake-store.js';
import type { IMessage } from './models/conversation.model.js';
import { settlePriceChange } from './rules/price-request.rules.js';
import type { IPriceChange } from './rules/product.rules.js';
import { assertVariantWasChosen } from './rules/variant-choice.rules.js';

const administrator = (text: string): IMessage => ({ from: 'administrator', text });
const assistant = (text: string): IMessage => ({ from: 'assistant', text });

describe('the price that was asked for', () => {
  const by = (value: number, change: IPriceChange['change'] = 'decrease_by', unit: IPriceChange['unit'] = 'dollars') => ({ change, value, unit });
  const settle = (current: number, proposed: IPriceChange, ...texts: string[]) =>
    settlePriceChange(current, proposed, texts.map(administrator));

  it.each([
    ['Make it $250', 299.99, by(50), 250],
    ['Make it $20', 25, by(20), 20],
    ['Make it 21', 5, by(4), 21],
    ['Drop it to $120', 149.99, by(29.99), 120],
    ['Set HP-BLK-001 to $1,250.50.', 300, by(950, 'increase_by'), 1250.5],
    ['Set it to -5 dollars', 300, by(5), -5],
    ['Make the size 9 $120', 149.99, by(9), 120],
    ['Change it from $300 to $250', 300, by(300), 250],
  ])('is stated in "%s"', (text, current, proposed, price) => {
    expect(settle(current, proposed, text)).toEqual({ change: 'set_to', value: price, unit: 'dollars' });
  });

  it.each([
    ['Take $5 off GC-25', by(5)],
    ['Actually, take another $1 off it', by(1)],
    ['Make RS-GRY-8 $12.50 more expensive', by(12.5, 'increase_by')],
    ['Raise the price by $10', by(10, 'increase_by')],
    ['Reduce it by 10%', by(10, 'decrease_by', 'percent')],
    ['Make it 10% cheaper', by(10, 'decrease_by', 'percent')],
    ['Take $5 off GC-25 and make GC-50 $45', by(5)],
    ['Make it half price', by(50, 'decrease_by', 'percent')],
  ])('is a difference in "%s"', (text, proposed) => {
    expect(settle(100, proposed, text)).toEqual(proposed);
  });

  it('can come from the request before an answer', () => {
    expect(settle(300, by(250), 'Make the headphones $250', 'the white one')).toMatchObject({ change: 'set_to', value: 250 });
    expect(settle(300, by(50), 'Take $50 off the headphones', 'the white one')).toEqual(by(50));
  });

  it('is asked for when several prices fit', () => {
    expect(() => settle(300, by(7), 'Make black $250, white $260')).toThrow('$250.00 or $260.00');
  });
});

describe('the variant that was asked for', () => {
  const build = (name: string, ...names: string[]) =>
    buildProduct({ name, variants: names.map((variant, index) => ({ id: `${index}`, sku: `SKU-${index}`, name: variant, price: 10 })) });
  const headphones = build('Premium Wireless Headphones', 'Black', 'White', 'Silver');
  const shoes = build('Running Shoes Pro', 'Gray - Size 8', 'Gray - Size 9', 'Blue - Size 8', 'Blue - Size 9');
  const cards = build('Digital Gift Card', '$25 Gift Card', '$50 Gift Card');
  const check = (product: typeof shoes, index: number, messages: IMessage[], price = 120) => () =>
    assertVariantWasChosen(product, product.variants[index]!, price, messages);

  it.each([
    ['a SKU', headphones, 0, [administrator('How much is sku-0?'), administrator('Make it $120')]],
    ['a SKU before a detour', headphones, 0, [administrator('How much is SKU-0?'), administrator('Is ORD-1 paid?'), administrator('Back to the headphones, make them $120')]],
    ['a color', headphones, 1, [administrator('Make the headphones $120'), assistant('Which one?'), administrator('the white one')]],
    ['several colors', headphones, 1, [administrator('Make the black and white headphones $120')]],
    ['color and size in separate messages', shoes, 3, [administrator('Make the blue shoes $120'), assistant('Which size?'), administrator('size 9')]],
    ['all of them', headphones, 2, [administrator('Make all headphones $120')]],
    ['a group', shoes, 2, [administrator('Make the blue ones $120')]],
    ['a ranking', headphones, 2, [administrator('Make the most expensive headphones $120')]],
    ['the only SKU in an answer', headphones, 2, [administrator('What costs the most?'), assistant('SKU-2.'), administrator('Make it $120')]],
  ])('can be named by %s', (_, product, index, messages) => {
    expect(check(product, index, messages)).not.toThrow();
  });

  it('is not confused with the new price', () => {
    const messages = [administrator('How much is SKU-0?'), administrator('Make it $50')];
    expect(check(cards, 0, messages, 50)).not.toThrow();
  });

  it.each([
    ['nothing but the product was named', headphones, 0, [administrator('Tell me about the headphones'), assistant('SKU-0, SKU-1, SKU-2'), administrator('Make it $120')]],
    ['another variant was named', headphones, 0, [administrator('Make the white one $120')]],
    ['the size is missing', shoes, 2, [administrator('Make the blue shoes $120')]],
    ['the color belonged to another product', headphones, 0, [administrator('How much is the black watch?'), administrator('And the headphones?'), administrator('Make it $120')]],
  ])('is asked for when %s', (_, product, index, messages) => {
    expect(check(product, index, messages)).toThrow('Ask them to choose: SKU-');
  });

  it('does not matter when there is only one', () => {
    expect(check(build('Mug', 'Default'), 0, [administrator('Make the mug $120')])).not.toThrow();
  });
});
