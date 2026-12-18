import { RuleViolation } from '../models/errors.model.js';

const MAX_PRICE = 1_000_000;
const MAX_DESCRIPTION_LENGTH = 2_000;
const LARGE_CHANGE_RATIO = 0.5;

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** Formats an amount as US dollars, for example 1234.5 as "$1,234.50". */
export function formatPrice(amount: number): string {
  return currency.format(amount);
}

/**
 * Throws `INVALID_PRICE` unless the price is a real number from $0 to $1,000,000 with at most two
 * decimal places. The store API does not validate prices, so a bad one would otherwise be saved.
 */
export function assertPrice(price: number): void {
  if (!Number.isFinite(price) || price < 0) {
    throw new RuleViolation('INVALID_PRICE', 'A price cannot be negative.');
  }
  if (price > MAX_PRICE) {
    throw new RuleViolation('INVALID_PRICE', `A price cannot exceed ${formatPrice(MAX_PRICE)}.`);
  }
  // Compare with a tolerance: 49.99 * 100 is 4998.999... in floating point.
  if (Math.abs(price * 100 - Math.round(price * 100)) > 1e-6) {
    throw new RuleViolation('INVALID_PRICE', 'A price can have at most two decimal places.');
  }
}

/** A price change as the model proposes it: set to an amount, or raise or lower by dollars or percent. */
export interface IPriceChange {
  change: 'set_to' | 'increase_by' | 'decrease_by';
  value: number;
  unit: 'dollars' | 'percent';
}

/**
 * Works out the price after a change, rounded to the cent. It is done in code because language
 * models are unreliable at arithmetic. Throws `INVALID_PRICE` for a negative or zero amount, or for
 * setting a price to a percentage.
 */
export function priceAfter(current: number, { change, value, unit }: IPriceChange): number {
  // "To -5" can arrive as any kind of change, and guessing that it means "5 off" could be wrong.
  if (value < 0) {
    const discount = unit === 'percent' ? `${-value}%` : formatPrice(-value);
    throw new RuleViolation(
      'INVALID_PRICE',
      `I did not propose this, because a price cannot be negative. To take ${discount} off instead, ask for "${discount} off".`,
    );
  }
  if (change === 'set_to') {
    if (unit === 'percent') {
      throw new RuleViolation('INVALID_PRICE', 'A price can be raised or lowered by a percentage, but not set to one.');
    }
    return value;
  }
  if (!Number.isFinite(value) || value === 0) {
    throw new RuleViolation('INVALID_PRICE', 'The amount to change a price by must be greater than zero.');
  }
  const difference = unit === 'percent' ? (current * value) / 100 : value;
  const price = change === 'increase_by' ? current + difference : current - difference;
  return Math.round(price * 100) / 100;
}

/**
 * Warnings for a valid but suspicious new price, such as one from a misplaced decimal point: the
 * item becoming free, or a move of more than 50% from the current price. Empty when nothing is off.
 */
export function priceWarnings(current: number, next: number): string[] {
  if (next === 0) return ['This makes the item free.'];
  if (current > 0 && Math.abs(next - current) / current > LARGE_CHANGE_RATIO) {
    const percent = Math.round((Math.abs(next - current) / current) * 100);
    return [`This is ${percent}% ${next > current ? 'higher' : 'lower'} than the current price.`];
  }
  return [];
}

/** Trims a product description and throws `INVALID_DESCRIPTION` if it is empty or over 2,000 characters. */
export function normalizeDescription(input: string): string {
  const description = input.trim();
  if (!description) {
    throw new RuleViolation('INVALID_DESCRIPTION', 'A product description cannot be empty.');
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new RuleViolation(
      'INVALID_DESCRIPTION',
      `A product description cannot exceed ${MAX_DESCRIPTION_LENGTH} characters.`,
    );
  }
  return description;
}
