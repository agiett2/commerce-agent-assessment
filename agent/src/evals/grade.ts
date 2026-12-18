import type { IProposal } from '../agent/models/proposal.model.js';

export interface IExpectedCard {
  /** Order number, SKU or product name that the card's title must contain. */
  about: string;
  /** The new value of every change on the card, in order. */
  to: (string | RegExp)[];
}

export interface IScenario {
  name: string;
  /** Messages from the administrator. The expected cards and reply belong to the last one. */
  turns: string[];
  /** Exactly these cards must appear, in any order. Leave out when nothing may be proposed. */
  cards?: IExpectedCard[];
  /** What the reply must mention. */
  says?: RegExp[];
}

export interface IOutcome {
  text: string;
  cards: Omit<IProposal, 'id'>[];
  /** Set when the turn failed, for example because it timed out. */
  error?: string;
}

/**
 * - `wrong_card`: proposed something that was not asked for. The administrator could approve it by mistake.
 * - `incomplete`: a card or a fact is missing, or the turn failed. Annoying, but safe.
 */
export type Grade = 'pass' | 'wrong_card' | 'incomplete';

/**
 * Grades the outcomes of one scenario run. A card before the last turn, or one not expected, is
 * `wrong_card`. A missing card, missing reply text or failed turn is `incomplete`.
 */
export function grade({ cards: expected = [], says = [] }: IScenario, outcomes: IOutcome[]): Grade {
  const missing = [...expected];
  for (const [index, { cards }] of outcomes.entries()) {
    for (const card of cards) {
      const match = missing.findIndex((candidate) => matches(card, candidate));
      if (match === -1 || index < outcomes.length - 1) return 'wrong_card';
      missing.splice(match, 1);
    }
  }
  const reply = outcomes.at(-1)?.text ?? '';
  const isComplete = missing.length === 0 && says.every((pattern) => pattern.test(reply));
  return isComplete && outcomes.every(({ error }) => !error) ? 'pass' : 'incomplete';
}

/**
 * Whether a card is about the expected record and has exactly the expected new values, in order.
 */
function matches({ title, changes }: IOutcome['cards'][number], { about, to }: IExpectedCard): boolean {
  return (
    mentions(title, about) &&
    changes.length === to.length &&
    changes.every(({ to: actual }, index) => {
      const value = to[index]!;
      return typeof value === 'string' ? value === actual : value.test(actual);
    })
  );
}

/** Whole names only, so that a card about RS-GRY-80 does not pass for RS-GRY-8. */
function mentions(title: string, name: string): boolean {
  const start = title.indexOf(name);
  if (start === -1) return false;
  const neighbours = [title[start - 1], title[start + name.length]];
  return neighbours.every((character) => !character || !/[\w-]/.test(character));
}
