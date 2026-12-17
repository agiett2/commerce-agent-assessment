import type { Content } from '@google/genai';
import { describe, expect, it } from 'vitest';
import { fitHistory } from './history.plugin.js';

const turn = (name: string, resultLength: number): Content[] => [
  { role: 'user', parts: [{ text: name }] },
  { role: 'model', parts: [{ functionCall: { id: name, name: 'list_orders' } }] },
  { role: 'user', parts: [{ functionResponse: { id: name, name: 'list_orders', response: { status: 'ok', data: 'x'.repeat(resultLength) } } }] },
  { role: 'model', parts: [{ text: `Answer to ${name}` }] },
];

describe('the history sent to the model', () => {
  it('leaves out long results of older turns, without touching the session', () => {
    const contents = ['one', 'two', 'three', 'four'].flatMap((name) => turn(name, 2_000));
    const original = structuredClone(contents);
    const fitted = fitHistory(contents, 100_000);
    expect(JSON.stringify(fitted.slice(0, 8)).match(/Outdated and removed/g)).toHaveLength(2);
    expect(fitted.slice(8)).toEqual(original.slice(8));
    expect(contents).toEqual(original);
  });

  it('keeps short results', () => {
    const contents = ['one', 'two', 'three', 'four'].flatMap((name) => turn(name, 50));
    expect(fitHistory(contents, 100_000)).toEqual(contents);
  });

  it('shortens long replies and the previous turn before it forgets one', () => {
    const contents = ['one', 'two', 'three'].flatMap((name) => turn(name, 1_000));
    contents[3] = { role: 'model', parts: [{ text: 'y'.repeat(2_000) }] };
    const text = JSON.stringify(fitHistory(contents, 1_200));
    expect(text).toContain('"one"');
    expect(text).toContain(`${'y'.repeat(200)}..."`);
    expect(fitHistory(contents, 1_200).slice(-4)).toEqual(contents.slice(-4));
  });

  it('drops whole turns, oldest first, when there is still no room', () => {
    const contents = ['one', 'two', 'three'].flatMap((name) => turn(name, 50));
    expect(fitHistory(contents, 300)).toEqual(contents.slice(4));
  });

  it('never drops the message being answered', () => {
    expect(fitHistory(turn('one', 1_000), 10)).toEqual(turn('one', 1_000));
  });
});
