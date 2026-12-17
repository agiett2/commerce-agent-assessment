import type { IMessage } from '../models/conversation.model.js';
import { RuleViolation } from '../models/errors.model.js';
import { formatPrice, type IPriceChange, priceAfter } from './product.rules.js';

const AMOUNT =
  /(?<![\w.-])(?<sign>-?)(?<dollar>\$?)(?<innerSign>-?)(?<digits>\d[\d,]*(?:\.\d+)?)(?![\w-]|\.\d)\s*(?<unit>%|percent\b|dollars?\b|bucks\b|usd\b)?/gi;
const CLAUSE_END = /[.;,](?=\s)|\b(?:and|but|then)\b/i;
const DIFFERENCE =
  /\b(?:off|less|more|cheaper|higher|lower|up|down|by|add|take|knock|drop|reduce|raise|increase|decrease|discount|extra|another|cut|minus|plus|bump)\b/i;
const DIFFERENCE_AFTER = /^\s*(?:off|less|more|cheaper|higher|lower|extra|discount|up|down)\b/i;
const TARGET_BEFORE = /\b(?:to|at|be|costs?)\s*$/i;
/** "Make it 250" names a price without a currency. "Size 9" does not. */
const BARE_PRICE_BEFORE = /\b(?:to|at|be|costs?|it|them|ones?)\s*$/i;
const UNRELATED_BEFORE = /\b(?:from|over|under|above|below|than|was)\s*$/i;

interface IStatedAmounts {
  /** "Make it $20" */
  targets: number[];
  /** "$20 off" and "down 20%" */
  differences: number[];
}

/**
 * Small models sometimes turn "make it $20" into "$20 off", or subtract by themselves and get it
 * wrong. When the administrator stated the new price, that price is used whatever the model made of it.
 */
export function settlePriceChange(current: number, proposed: IPriceChange, messages: IMessage[]): IPriceChange {
  if (proposed.change === 'set_to') return proposed;
  const [latest = '', ...earlier] = messages.filter(({ from }) => from === 'administrator').map(({ text }) => text).reverse();

  const stated = statedAmounts(latest);
  if (!hasAmounts(stated)) {
    // For example "the white one", which answers a question about an earlier request.
    if (DIFFERENCE.test(latest)) return proposed;
    const { targets, differences } = earlier.map(statedAmounts).find(hasAmounts) ?? stated;
    const isTarget = targets.includes(proposed.value) && !differences.includes(proposed.value);
    return isTarget ? setTo(proposed.value) : proposed;
  }

  const { targets, differences } = stated;
  if (targets.length === 0 || differences.includes(proposed.value)) return proposed;
  if (targets.includes(proposed.value)) return setTo(proposed.value);
  const calculated = proposed.value > 0 ? priceAfter(current, proposed) : undefined;
  if (calculated !== undefined && targets.includes(calculated)) return setTo(calculated);
  if (targets.length === 1) return setTo(targets[0]!);
  throw new RuleViolation('UNCLEAR_PRICE', `I am not sure which price you mean: ${targets.map(formatPrice).join(' or ')}?`);
}

function setTo(value: number): IPriceChange {
  return { change: 'set_to', value, unit: 'dollars' };
}

function hasAmounts({ targets, differences }: IStatedAmounts): boolean {
  return targets.length + differences.length > 0;
}

function statedAmounts(text: string): IStatedAmounts {
  const amounts: IStatedAmounts = { targets: [], differences: [] };
  for (const match of text.matchAll(AMOUNT)) {
    const { sign, innerSign, dollar, digits, unit } = match.groups!;
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    const value = Number(digits!.replaceAll(',', '')) * (sign || innerSign ? -1 : 1);
    const isPercent = unit === '%' || unit?.toLowerCase() === 'percent';

    if (isPercent || DIFFERENCE_AFTER.test(after)) amounts.differences.push(value);
    else if (UNRELATED_BEFORE.test(before)) continue;
    else if (TARGET_BEFORE.test(before)) amounts.targets.push(value);
    else if (DIFFERENCE.test(clauseAround(before, after))) amounts.differences.push(value);
    else if (dollar || unit || BARE_PRICE_BEFORE.test(before)) amounts.targets.push(value);
  }
  return amounts;
}

function clauseAround(before: string, after: string): string {
  return `${before.split(CLAUSE_END).at(-1)} ${after.split(CLAUSE_END)[0]}`;
}
