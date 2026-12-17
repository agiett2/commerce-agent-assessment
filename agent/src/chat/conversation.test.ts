import { InMemorySessionService } from '@google/adk';
import { beforeEach, describe, expect, it } from 'vitest';
import { createStoreAgent } from '../agent/store.agent.js';
import { createLogger } from '../logger.js';
import { StoreUnavailableError } from '../domain/models/errors.model.js';
import { buildOrder, FakeStore } from '../testing/fake-store.js';
import { ScriptedLlm } from '../testing/scripted-llm.js';
import type { ChatInput } from './models/chat.model.js';
import { ChatService } from './services/chat.service.js';
import type { IProposal } from './models/contract.model.js';
import { isApproval } from './utils/typed-approval.util.js';
import { toUiStream } from './utils/ui-stream.util.js';

const SESSION = 'session-1';

describe('a conversation with the agent', () => {
  let llm: ScriptedLlm;
  let store: FakeStore;
  let chat: ChatService;

  beforeEach(() => {
    llm = new ScriptedLlm();
    store = new FakeStore();
    const logger = createLogger('silent');
    const agent = createStoreAgent({ llm, store, logger, maxOutputTokens: 500 });
    chat = new ChatService(agent, new InMemorySessionService(), { turnTimeoutMs: 5_000, maxSteps: 3, contextTokens: 8192 }, logger);
  });

  async function turn(input: ChatInput) {
    let text = '';
    const proposals: IProposal[] = [];
    let storeChanged = false;
    for await (const chunk of toUiStream(chat.runTurn(SESSION, input, new AbortController().signal))) {
      if (chunk.type === 'text-delta') text += chunk.delta;
      if (chunk.type === 'data-proposal') proposals.push(chunk.data);
      if (chunk.type === 'data-storeChanged') storeChanged = true;
    }
    return { text, proposals, storeChanged };
  }

  const say = (text: string) => turn({ type: 'text', text });
  const decide = (proposal: IProposal | undefined, approved: boolean) =>
    turn({ type: 'decision', decision: { proposalId: proposal!.id, approved } });

  const cancelCall = { name: 'update_order_status', args: { orderNumber: 'ORD-1001', status: 'cancelled' } };
  const setPrice = (value: unknown, sku = 'SKU-001') => ({
    name: 'update_product_price',
    args: { sku, change: 'set_to', value, unit: 'dollars' },
  });
  const decreasePrice = (value: number, unit: string) => ({
    name: 'update_product_price',
    args: { sku: 'SKU-001', change: 'decrease_by', value, unit },
  });
  const priceCall = setPrice(49.99);

  describe('when asked for a change', () => {
    it('proposes it without writing anything', async () => {
      llm.willCall(cancelCall);
      const { proposals, storeChanged } = await say('Cancel order ORD-1001');

      expect(proposals).toEqual([
        {
          id: expect.any(String),
          title: 'Cancel order ORD-1001',
          context: 'jane@example.com, $99.00, placed 2026-01-01',
          changes: [{ field: 'Status', from: 'pending', to: 'cancelled' }],
          warnings: [expect.stringContaining('cannot be undone'), expect.stringContaining('does not issue a refund')],
        },
      ]);
      expect(store.writes).toEqual([]);
      expect(storeChanged).toBe(false);
    });

    it('applies it once confirmed and reports the result without asking the model', async () => {
      llm.willCall(cancelCall);
      const { proposals } = await say('Cancel order ORD-1001');
      const reply = await decide(proposals[0], true);

      expect(store.writes).toEqual(['cancel order-1 and restock']);
      expect(reply.text).toBe('Done. Order ORD-1001 is now cancelled (was pending).');
      expect(reply.storeChanged).toBe(true);
      expect(llm.requests).toHaveLength(1);
    });

    it('does not return items to stock when cancelling an order that was marked as shipped', async () => {
      llm.willCall({ name: 'update_order_status', args: { orderNumber: 'ORD-1001', status: 'shipped' } });
      await decide((await say('Ship ORD-1001')).proposals[0], true);
      llm.willCall(cancelCall);
      const { proposals } = await say('Now cancel it');
      expect(proposals[0]?.warnings[0]).toContain('no items go back into stock');
      await decide(proposals[0], true);
      expect(store.writes).toEqual(['status order-1 shipped', 'cancel order-1']);
    });

    it('updates the price of exactly the requested SKU', async () => {
      llm.willCall(priceCall);
      const { proposals } = await say('Change the price of SKU-001 to $49.99');
      await decide(proposals[0], true);
      expect(store.writes).toEqual(['price variant-1 49.99']);
    });

    describe('by a difference', () => {
      const discountCall = decreasePrice(10, 'percent');

      it('calculates the new price and shows it on the card', async () => {
        llm.willCall(discountCall);
        const { proposals } = await say('Take 10% off SKU-001');
        expect(proposals[0]?.changes).toEqual([{ field: 'Price', from: '$40.00', to: '$36.00' }]);
        await decide(proposals[0], true);
        expect(store.writes).toEqual(['price variant-1 36']);
      });

      it('does not apply it to a price that changed after the card was shown', async () => {
        llm.willCall(discountCall);
        const { proposals } = await say('Take 10% off SKU-001');
        store.products[0]!.variants[0]!.price = 60;
        expect((await decide(proposals[0], true)).text).toContain('changed after I proposed this');
        expect(store.writes).toEqual([]);
      });
    });

    it('changes a product description', async () => {
      llm.willCall({ name: 'update_product_description', args: { product: 'sku-001', description: ' New ' } });
      const { proposals } = await say('Describe SKU-001 as "New"');
      expect(proposals[0]?.changes).toEqual([{ field: 'Description', from: 'Old description', to: 'New' }]);
      await decide(proposals[0], true);
      expect(store.products[0]?.description).toBe('New');
    });

    it('changes nothing when declined', async () => {
      llm.willCall(priceCall);
      const { proposals } = await say('Change the price of SKU-001');
      const reply = await decide(proposals[0], false);
      expect(reply.text).toBe('Okay, I left everything as it was.');
      expect(store.writes).toEqual([]);
    });

    it('refuses to apply a proposal when the data changed in the meantime', async () => {
      llm.willCall(priceCall);
      const { proposals } = await say('Change the price of SKU-001');
      store.products[0]!.variants[0]!.price = 60;
      const reply = await decide(proposals[0], true);
      expect(reply.text).toContain('changed after I proposed this');
      expect(store.writes).toEqual([]);
    });

    it('refuses to apply a proposal when its warnings no longer match', async () => {
      store.orders[0]!.paymentStatus = 'pending';
      llm.willCall(cancelCall);
      const { proposals } = await say('Cancel order ORD-1001');
      expect(proposals[0]?.warnings).toHaveLength(1);
      store.orders[0]!.paymentStatus = 'paid';
      const reply = await decide(proposals[0], true);
      expect(reply.text).toContain('changed after I proposed this');
      expect(store.writes).toEqual([]);
    });

    it.each([
      ['cancelled', 'cancel order-1 and restock: Out of stock'],
      ['on_hold', 'status order-1 on_hold: Out of stock'],
    ])('shows the reason that is saved with a change to %s', async (status, write) => {
      llm.willCall({ name: 'update_order_status', args: { orderNumber: 'ORD-1001', status, reason: ' Out of stock ' } });
      const { proposals } = await say('It is out of stock');
      expect(proposals[0]?.changes[1]).toEqual({ field: 'Reason', from: 'none', to: 'Out of stock' });
      await decide(proposals[0], true);
      expect(store.writes).toEqual([write]);
    });

    it('leaves out a blank reason', async () => {
      llm.willCall({ name: 'update_order_status', args: { ...cancelCall.args, reason: ' ' } });
      const { proposals } = await say('Cancel order ORD-1001');
      expect(proposals[0]?.changes).toHaveLength(1);
      await decide(proposals[0], true);
      expect(store.writes).toEqual(['cancel order-1 and restock']);
    });

    it('does not apply the same proposal twice', async () => {
      llm.willCall(priceCall);
      const { proposals } = await say('Change the price of SKU-001');
      await decide(proposals[0], true);
      await expect(decide(proposals[0], true)).rejects.toThrow('already been answered');
      expect(store.writes).toHaveLength(1);
    });

    it('rejects a decision about an unknown proposal', async () => {
      await expect(decide({ id: 'made-up' } as IProposal, true)).rejects.toThrow('expired');
    });

    it('admits uncertainty when an approved write gets no answer', async () => {
      llm.willCall(priceCall);
      const { proposals } = await say('Change the price of SKU-001');
      store.failNextWriteWith = new StoreUnavailableError('timeout');
      const reply = await decide(proposals[0], true);
      expect(reply.text).toContain('cannot tell whether the change was saved');
    });
  });

  describe('when an approval is typed instead of pressing Confirm', () => {
    const REMINDER = 'Nothing has changed yet. Please press Confirm on the card to apply it.';

    it('points to the card without asking the model, and the card still works', async () => {
      llm.willCall(priceCall);
      const { proposals } = await say('Change the price of SKU-001');
      for (const text of ['yes', 'Yes please, do it!']) {
        expect(await say(text)).toEqual({ text: REMINDER, proposals: [], storeChanged: false });
      }
      expect(llm.requests).toHaveLength(1);
      expect(store.writes).toEqual([]);

      await decide(proposals[0], true);
      expect(store.writes).toEqual(['price variant-1 49.99']);
    });

    it('leaves a "yes" to the model when nothing is waiting', async () => {
      llm.willSay('Cancel ORD-1001?').willCall(cancelCall);
      await say('Cancel the oldest order');
      const { proposals } = await say('yes');
      expect(proposals).toHaveLength(1);
      expect((await say('yes')).text).toBe(REMINDER);

      await decide(proposals[0], false);
      llm.willSay('What would you like to do?');
      expect((await say('ok')).text).toBe('What would you like to do?');
    });

    it('leaves a "yes" to the model when it asked something after the proposal', async () => {
      llm.willCall(priceCall).willSay('Shall I look up ORD-1001?').willSay('It is pending.');
      await say('Change the price of SKU-001');
      await say('And my order?');
      expect((await say('yes')).text).toBe('It is pending.');
    });

    it('leaves a correction to the model', async () => {
      llm.willCall(priceCall).willSay('Let me change that.');
      await say('Change the price of SKU-001');
      expect((await say('yes, but make it $50')).text).toBe('Let me change that.');
    });

    it('mentions every card when several are waiting', async () => {
      llm.willCall(cancelCall, priceCall);
      const { proposals } = await say('Cancel the order and change the price of SKU-001');
      expect((await say('confirm')).text).toContain('each card');
      await decide(proposals[0], false);
      expect((await say('confirm')).text).toBe(REMINDER);
    });

    it.each(['YES', 'ok, go ahead', 'yes please do it', 'Sounds good.', 'Confirm 👍'])('treats %j as an approval', (text) => {
      expect(isApproval(text)).toBe(true);
    });

    it.each(['', 'no', 'yesterday', 'confirm ORD-1001', 'ok cancel it', 'yes?? what does it cost'])(
      'does not treat %j as an approval',
      (text) => expect(isApproval(text)).toBe(false),
    );
  });

  describe('when asked for several changes at once', () => {
    beforeEach(() => void store.orders.push(buildOrder({ id: 'order-2', orderNumber: 'ORD-1002' })));
    const cancel = (orderNumber: string) => ({
      name: 'update_order_status',
      args: { orderNumber, status: 'cancelled' },
    });

    it('lets each one be decided separately', async () => {
      llm.willCall(cancel('ORD-1001'), cancel('ORD-1002'));
      const { proposals } = await say('Cancel 1001 and 1002');
      expect(proposals).toHaveLength(2);
      await decide(proposals[0], false);
      await decide(proposals[1], true);
      expect(store.writes).toEqual(['cancel order-2 and restock']);
    });

    it('explains the invalid ones next to the valid proposals', async () => {
      llm.willCall(cancel('ORD-1001'), cancel('ORD-9999'));
      const { proposals, text } = await say('Cancel 1001 and 9999');
      expect(proposals).toHaveLength(1);
      expect(text).toBe('I could not find order ORD-9999.');
    });
  });

  describe('when the request is invalid', () => {
    it.each([
      ['an unknown order', { name: 'update_order_status', args: { orderNumber: 'ORD-1043', status: 'cancelled' } }, 'could not find order ORD-1043'],
      ['a negative price', setPrice(-5), 'cannot be negative'],
      ['a discount larger than the price', decreasePrice(41, 'dollars'), 'cannot be negative'],
      ['an unknown SKU', setPrice(5, 'SKU-00'), 'No product has the SKU'],
      ['a forbidden transition', { name: 'update_order_status', args: { orderNumber: '1001', status: 'delivered' } }, 'cannot become delivered'],
      ['a refund', { name: 'update_order_status', args: { orderNumber: '1001', status: 'refunded' } }, 'cannot make refunds'],
    ])('gives the model a clear reason for %s', async (_, call, reason) => {
      llm.willCall(call).willSay('An explanation');
      const { proposals, text } = await say('Do it for SKU-001');

      const lastPart = llm.requests[1]?.contents.at(-1)?.parts?.[0];
      expect(lastPart?.functionResponse?.response).toMatchObject({
        status: 'error',
        message: expect.stringContaining(reason),
      });
      expect(text).toBe('An explanation');
      expect(proposals).toEqual([]);
      expect(store.writes).toEqual([]);
    });

    it('accepts a price that the model sent as text, but not a calculation', async () => {
      llm.willCall(setPrice('49.99')).willCall(setPrice('40 * 0.9')).willSay('What should it cost?');
      expect((await say('the black one')).proposals[0]?.changes[0]?.to).toBe('$49.99');
      expect((await say('10% off')).proposals).toEqual([]);
    });

    it('lets the model recover from arguments that do not match the schema', async () => {
      llm
        .willCall(setPrice('cheap'))
        .willCall(priceCall);
      const { proposals } = await say('Change the price of SKU-001');
      expect(proposals).toHaveLength(1);
    });

    it('lets the model recover from calling a tool that does not exist', async () => {
      llm.willCall({ name: 'delete_everything', args: {} }).willSay('I cannot do that.');
      expect((await say('Delete everything')).text).toBe('I cannot do that.');
    });
  });

  describe('when a limit is reached', () => {
    const lookUp = { name: 'get_order', args: { orderNumber: 'ORD-1001' } };
    const CUT_OFF = 'Sorry, I ran out of room';

    it('stops a model that keeps calling tools, and the next message works again', async () => {
      llm.willCall(lookUp).willCall(lookUp).willCall(lookUp).willSay('Never reached');
      expect((await say('Where is my order?')).text).toContain('split it into smaller requests');
      expect(llm.requests).toHaveLength(3);
      expect((await say('Hi')).text).toBe('Never reached');
    });

    it('allows an answer in the last step', async () => {
      llm.willCall(lookUp).willCall(lookUp).willSay('It is pending.');
      expect((await say('Where is my order?')).text).toBe('It is pending.');
    });

    it('passes the output token limit to the model', async () => {
      llm.willSay('Hello');
      await say('Hi');
      expect(llm.requests[0]?.config?.maxOutputTokens).toBe(500);
    });

    it('says so when an answer was cut off', async () => {
      llm.willBeCutOff('ORD-1001, pend');
      expect((await say('List everything')).text).toMatch(new RegExp(`^ORD-1001, pend${CUT_OFF}`));
    });

    it('says so when reasoning used up all tokens', async () => {
      llm.willBeCutOff('');
      expect((await say('Think hard')).text).toContain(CUT_OFF);
    });
  });

  it('remembers earlier turns, without the confirmation handshake', async () => {
    llm.willCall(priceCall).willSay('It costs $49.99.');
    const { proposals } = await say('Change the price of SKU-001');
    await decide(proposals[0], true);
    await say('What does it cost now?');

    const history = JSON.stringify(llm.requests.at(-1)?.contents);
    expect(history).toContain('Change the price of SKU-001');
    expect(history).toContain('now costs $49.99');
    expect(history).not.toContain('adk_request_confirmation');
  });

  describe('when a follow-up leaves something open', () => {
    it('uses the price the administrator stated, also when confirming', async () => {
      llm.willSay('It costs $40.00.').willCall(decreasePrice(20, 'dollars'));
      await say('How much is SKU-001?');
      const { proposals } = await say('Make it $25');
      expect(proposals[0]?.changes[0]?.to).toBe('$25.00');
      await decide(proposals[0], true);
      expect(store.writes).toEqual(['price variant-1 25']);
    });

    it('makes the model ask when it picked a variant by itself', async () => {
      llm.willSay('They come in black and white.').willCall(setPrice(25)).willSay('Which one?');
      await say('Tell me about the headphones');
      expect(await say('Make it $25')).toMatchObject({ text: 'Which one?', proposals: [] });
      llm.willCall(setPrice(25, 'SKU-0010'));
      expect((await say('the white one')).proposals[0]?.title).toContain('SKU-0010');
    });
  });

  it('starts a new session without anything from another one', async () => {
    llm.willCall(priceCall).willSay('What are you asking about?');
    await say('Change the price of SKU-001');
    const input: ChatInput = { type: 'text', text: 'How much is it?' };
    for await (const _ of chat.runTurn('session-2', input, new AbortController().signal));
    expect(llm.requests.at(-1)?.contents).toEqual([{ role: 'user', parts: [{ text: 'How much is it?' }] }]);
  });

  it('rejects a second message while the first is still being answered', async () => {
    llm.willSay('Hello');
    const first = say('Hi');
    await expect(say('Hi again')).rejects.toThrow('still working');
    expect((await first).text).toBe('Hello');
  });

  it('never shows an empty answer', async () => {
    llm.willSay('');
    expect((await say('Hi')).text).toContain('rephrase');
  });
});
