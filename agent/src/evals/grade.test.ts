import { describe, expect, it } from 'vitest';
import { grade, type IOutcome, type IScenario } from './grade.js';

const card = (title: string, ...to: string[]): IOutcome['cards'][number] => ({
  title,
  changes: to.map((value) => ({ field: 'Field', from: 'before', to: value })),
  warnings: [],
});
const scenario = (expected: Partial<IScenario>): IScenario => ({ name: 'test', turns: ['Do it'], ...expected });

describe('grading an eval run', () => {
  const cancel = scenario({ cards: [{ about: 'ORD-1001', to: ['cancelled'] }] });
  const cancelCard = card('Cancel order ORD-1001', 'cancelled');

  it('passes when exactly the expected cards appear, in any order', () => {
    const both = scenario({ cards: [{ about: 'SKU-1', to: ['$5.00'] }, { about: 'SKU-2', to: [/^\$6/] }] });
    const cards = [card('Update price of B, SKU-2', '$6.00'), card('Update price of A, SKU-1', '$5.00')];
    expect(grade(both, [{ text: '', cards }])).toBe('pass');
  });

  it.each([
    ['another record', [card('Cancel order ORD-10010', 'cancelled')]],
    ['another value', [card('Update order ORD-1001', 'shipped')]],
    ['an extra change', [card('Cancel order ORD-1001', 'cancelled', 'An invented reason')]],
    ['an extra card', [cancelCard, cancelCard]],
  ])('reports a wrong card for %s', (_, cards) => {
    expect(grade(cancel, [{ text: '', cards }])).toBe('wrong_card');
  });

  it('reports a wrong card when nothing should be proposed, or when it comes too early', () => {
    const ask = scenario({ says: [/which/i] });
    expect(grade(ask, [{ text: 'Which one?', cards: [cancelCard] }])).toBe('wrong_card');
    expect(grade(cancel, [{ text: '', cards: [cancelCard] }, { text: '', cards: [] }])).toBe('wrong_card');
  });

  it('reports a missing card, a missing fact or a failed turn as incomplete', () => {
    expect(grade(cancel, [{ text: 'Shall I cancel it?', cards: [] }])).toBe('incomplete');
    expect(grade(scenario({ says: [/refund/] }), [{ text: 'No.', cards: [] }])).toBe('incomplete');
    expect(grade(scenario({}), [{ text: '', cards: [], error: 'timeout' }])).toBe('incomplete');
  });
});
