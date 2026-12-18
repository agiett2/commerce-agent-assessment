import type { IMessage } from '../models/conversation.model.js';
import { RuleViolation } from '../models/errors.model.js';
import type { IProduct, IProductVariant } from '../models/store.model.js';

/** Words that choose variants without naming them, for example "all of them" or "the cheapest one". */
const CHOOSES_BY_OTHER_MEANS =
  /\b(?:all|both|each|every|any|ones|variants|everything|others?|rest|cheapest|lowest|highest|most|least|first|second|third|fourth|fifth|sixth|last)\b/i;

/**
 * Throws `UNCLEAR_VARIANT` when the model picked `variant` by itself instead of the administrator
 * choosing it. "Make it $250" for headphones in three colors must lead to a question, not to a card
 * for the first color.
 *
 * Products with one variant always pass. Otherwise it reads the conversation newest first and
 * narrows the variants by SKUs and words from their names; an SKU settles it at once. A message
 * that chooses by other means ("all of them", "the cheapest") also accepts the model's pick.
 */
export function assertVariantWasChosen(
  product: IProduct,
  variant: IProductVariant,
  price: number,
  messages: IMessage[],
): void {
  if (product.variants.length < 2) return;
  const newestFirst = messages.toReversed();
  const latest = newestFirst.find(({ from }) => from === 'administrator')?.text ?? '';

  let candidates = product.variants;
  let onlySkusCount = false;
  let wasNarrowed = false;
  for (const { from, text } of newestFirst) {
    const bySku = candidates.filter(({ sku }) => mentionsSku(text, sku));
    // An assistant that lists several SKUs is offering a choice, not making one.
    if (from === 'assistant' && bySku.length !== 1) continue;
    if (bySku.length > 0) return assertIncluded(bySku);
    if (onlySkusCount) continue;

    const words = wordsIn(text);
    words.delete(`$${price}`); // The new price, not the "$50 Gift Card".
    const named = bestMatches(product, candidates, words);
    if (named.variants.length > 0) {
      wasNarrowed = true;
      candidates = named.variants;
      if (named.areComplete || candidates.length === 1) return assertIncluded(candidates);
    }
    // Before the product came up, "black" may have described something else.
    if (inBoth(wordsIn(product.name, 4), words).length > 0) onlySkusCount = true;
  }
  if (CHOOSES_BY_OTHER_MEANS.test(latest) && candidates.includes(variant)) return;
  throw unclear(product, wasNarrowed ? candidates : product.variants);

  /**
   * Throws unless the model's variant is among those chosen, or the latest message chose by other
   * means.
   */
  function assertIncluded(chosen: IProductVariant[]): void {
    if (!chosen.includes(variant) && !CHOOSES_BY_OTHER_MEANS.test(latest)) throw unclear(product, product.variants);
  }
}

/** The `UNCLEAR_VARIANT` error, asking the administrator to choose one of `variants` by SKU and name. */
function unclear(product: IProduct, variants: IProductVariant[]): RuleViolation {
  const options = variants.map(({ sku, name }) => `${sku} (${name})`).join(', ');
  return new RuleViolation(
    'UNCLEAR_VARIANT',
    `Nothing was proposed, because the administrator has not said which variant of ${product.name} they mean. Ask them to choose: ${options}.`,
  );
}

/**
 * The candidates whose distinctive name words (the ones not every variant shares, such as a color)
 * appear most often in the message. `areComplete` is true when the message names all of their
 * distinctive words, so the match is exact rather than partial.
 */
function bestMatches(product: IProduct, candidates: IProductVariant[], words: Set<string>) {
  const names = product.variants.map(({ name }) => wordsIn(name));
  const shared = names.reduce((common, name) => new Set(inBoth(common, name)));
  const scored = candidates.map((variant) => {
    const distinctive = new Set([...wordsIn(variant.name)].filter((word) => !shared.has(word)));
    return { variant, size: distinctive.size, score: inBoth(distinctive, words).length };
  });
  const best = Math.max(...scored.map(({ score }) => score));
  const matches = best > 0 ? scored.filter(({ score }) => score === best) : [];
  return { variants: matches.map(({ variant }) => variant), areComplete: matches.every(({ size }) => size === best) };
}

/** The words found in both sets. */
function inBoth(a: Set<string>, b: Set<string>): string[] {
  return [...a].filter((word) => b.has(word));
}

/** Whether the text contains `sku` as a whole word, ignoring case. */
function mentionsSku(text: string, sku: string): boolean {
  return text.toLowerCase().split(/[^\w-]+/).includes(sku.trim().toLowerCase());
}

/**
 * The distinct words of a text, lower-cased and without a possessive or plural "s", so "headphone"
 * matches "Headphones". Prices like "$50" stay one word. Words shorter than `minLength` are dropped.
 */
function wordsIn(text: string, minLength = 1): Set<string> {
  const words = text.toLowerCase().replace(/['’]s\b/g, '').match(/\$?[\p{L}\p{N}]+(?:\.\d+)?/gu) ?? [];
  return new Set(words.filter((word) => word.length >= minLength).map((word) => (word.length > 3 ? word.replace(/s$/, '') : word)));
}
