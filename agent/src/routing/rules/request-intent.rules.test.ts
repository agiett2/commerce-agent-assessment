import { describe, expect, it } from 'vitest';
import type { IMessage } from '../../domain/models/conversation.model.js';
import { classifyRequest } from './request-intent.rules.js';

const administrator = (text: string): IMessage => ({ from: 'administrator', text });
const assistant = (text: string): IMessage => ({ from: 'assistant', text });
const classify = (...texts: string[]) => classifyRequest(texts.map(administrator));

describe('classifyRequest', () => {
  it.each([
    'Cancel order ORD-1001',
    'Mark ORD-1002 as shipped',
    'Change the price of HP-BLK-001 to $279.99',
    'Raise RS-GRY-8 to $162.49',
    'set hp-blk-001 to $250',
    'Cancel ORD-1008 because the customer changed their mind',
  ])('treats "%s" as a simple change', (text) => {
    expect(classify(text)).toEqual({ intent: 'change', complexity: 'simple', reasons: [] });
  });

  it.each([
    ['Cancel ORD-1001 and ORD-1008', 'several records'],
    ['Set all the wireless headphones to $250', 'several records'],
    ['Cancel the oldest pending order', 'relative choice'],
    ['Reduce the price of GC-50 by 10%', 'calculation'],
    ['Take $5 off GC-25', 'calculation'],
    ['Make it $250', 'no order number or SKU'],
    ['Change the description of the Digital Gift Card to: The easy gift.', 'no order number or SKU'],
    ['Actually, set HP-BLK-001 to $250', 'correction'],
  ])('treats "%s" as a complex change: %s', (text, reason) => {
    const result = classify(text);
    expect(result).toMatchObject({ intent: 'change', complexity: 'complex' });
    expect(result.reasons).toContain(reason);
  });

  it('treats an answer to a question as part of the request it answers', () => {
    const messages = [administrator('Make the wireless headphones $250'), assistant('Which color?'), administrator('the white one')];
    expect(classifyRequest(messages)).toMatchObject({ intent: 'change', complexity: 'complex', reasons: expect.arrayContaining(['answer to a question']) });
  });

  it('treats "yes" to an offered change as a complex change, even after a lookup', () => {
    const messages = [
      administrator('What is the next step for an order that is currently pending?'),
      assistant('The next step is to confirm it. Would you like me to confirm the order for you?'),
      administrator('Yes'),
    ];
    expect(classifyRequest(messages)).toMatchObject({
      intent: 'change',
      complexity: 'complex',
      reasons: expect.arrayContaining(['answer to a question', 'no order number or SKU']),
    });
  });

  it('skips earlier answers to find the request a repeated "yes" belongs to', () => {
    const messages = [
      administrator('Make the wireless headphones $250'),
      assistant('Which color do you mean?'),
      administrator('Yes'),
      assistant('The headphones come in black, white and silver. Which one do you mean?'),
      administrator('Yes'),
    ];
    expect(classifyRequest(messages)).toMatchObject({ intent: 'change', complexity: 'complex' });
  });

  it('does not treat "yes" to an offered lookup as a change', () => {
    const messages = [administrator('Is ORD-1001 pending?'), assistant('It is. Do you want to see its items?'), administrator('Yes')];
    expect(classifyRequest(messages)).toEqual({ intent: 'lookup', complexity: 'simple', reasons: [] });
  });

  it.each(['Show pending orders', 'How much is GC-50?', 'Which pending order is the oldest?', 'Tell me about the running shoes'])(
    'treats "%s" as a simple lookup, however it is worded',
    (text) => expect(classify(text)).toEqual({ intent: 'lookup', complexity: 'simple', reasons: [] }),
  );

  it('does not treat a product name with a hyphen as an ID', () => {
    expect(classify('Make the Classic Cotton T-Shirt $25').reasons).toContain('no order number or SKU');
  });

  it('classifies only the latest message', () => {
    expect(classify('Cancel the oldest pending order', 'Cancel ORD-1001').complexity).toBe('simple');
  });

  it('leaves everything else to the regular model', () => {
    expect(classify('Write me a poem about the sea')).toEqual({ intent: 'other', complexity: 'simple', reasons: [] });
  });
});
