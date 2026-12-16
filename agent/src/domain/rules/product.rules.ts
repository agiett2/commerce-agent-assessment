import { RuleViolation } from '../models/errors.model.js';

const MAX_PRICE = 1_000_000;
const MAX_DESCRIPTION_LENGTH = 2_000;
const LARGE_CHANGE_RATIO = 0.5;

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatPrice(amount: number): string {
  return currency.format(amount);
}

/** The store API does not validate prices, so a negative price would otherwise be saved. */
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

/** Valid but suspicious prices, for example a misplaced decimal point. */
export function priceWarnings(current: number, next: number): string[] {
  if (next === 0) return ['This makes the item free.'];
  if (current > 0 && Math.abs(next - current) / current > LARGE_CHANGE_RATIO) {
    const percent = Math.round((Math.abs(next - current) / current) * 100);
    return [`This is ${percent}% ${next > current ? 'higher' : 'lower'} than the current price.`];
  }
  return [];
}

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
