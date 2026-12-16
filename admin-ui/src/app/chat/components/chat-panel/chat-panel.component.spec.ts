import { TestBed } from '@angular/core/testing';
import type { ChatMessage, IProposal } from '@agent/contract';
import type { InferUIMessageChunk } from 'ai';
import { StoreService } from '../../../store/services/store.service';
import { ChatPanel } from './chat-panel.component';

const PROPOSAL: IProposal = {
  id: 'proposal-1',
  title: 'Cancel order ORD-1001',
  changes: [{ field: 'Status', from: 'pending', to: 'cancelled' }],
  warnings: ['This cannot be undone.'],
};

const textReply = (text: string): InferUIMessageChunk<ChatMessage>[] => [
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: text },
  { type: 'text-end', id: 't' },
];

function sse(chunks: InferUIMessageChunk<ChatMessage>[]): Response {
  const body = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

describe('ChatPanel', () => {
  const reload = vi.fn();
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.configureTestingModule({ providers: [{ provide: StoreService, useValue: { reload } }] });
  });

  afterEach(() => vi.unstubAllGlobals());

  async function setUp() {
    const fixture = TestBed.createComponent(ChatPanel);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...element.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label);
    const send = async (text: string) => {
      const textarea = element.querySelector('textarea')!;
      textarea.value = text;
      textarea.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      button('Send')!.click();
    };
    const sees = (text: string) => vi.waitFor(() => expect(element.textContent).toContain(text));
    return { element, button, send, sees };
  }

  const sentBody = (call: number) => JSON.parse(String(fetchMock.mock.calls[call]?.[1]?.body));

  it('sends only the newest message and shows the streamed answer', async () => {
    fetchMock.mockResolvedValueOnce(sse(textReply('Hello there')));
    const { send, sees } = await setUp();
    await send('Hi');
    await sees('Hello there');
    expect(sentBody(0)).toMatchObject({ id: expect.any(String), message: { parts: [{ type: 'text', text: 'Hi' }] } });
  });

  it('shows a proposal, sends the confirmation, and refreshes the dashboard', async () => {
    fetchMock
      .mockResolvedValueOnce(sse([{ type: 'data-proposal', id: PROPOSAL.id, data: PROPOSAL }]))
      .mockResolvedValueOnce(sse([{ type: 'data-storeChanged', data: {}, transient: true }, ...textReply('Done.')]));
    const { button, send, sees } = await setUp();

    await send('Cancel 1001');
    await sees('This cannot be undone.');
    expect(reload).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(button('Confirm')?.disabled).toBe(false));
    button('Confirm')!.click();

    await sees('Done.');
    await sees('✓ Confirmed');
    expect(button('Confirm')).toBeUndefined();
    expect(sentBody(1)).toMatchObject({
      id: sentBody(0).id,
      message: { parts: [{ type: 'data-decision', data: { proposalId: 'proposal-1', approved: true } }] },
    });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('shows errors and can retry', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('The assistant is not running right now.', { status: 502 }))
      .mockResolvedValueOnce(sse(textReply('Back again')));
    const { button, send, sees } = await setUp();
    await send('Hi');
    await sees('not running right now');
    button('Try again')!.click();
    await sees('Back again');
    expect(sentBody(1).message.parts[0].text).toBe('Hi');
  });

  it('renders markup in answers as text', async () => {
    fetchMock.mockResolvedValueOnce(sse(textReply('<img src=x>')));
    const { element, send, sees } = await setUp();
    await send('Hi');
    await sees('<img src=x>');
    expect(element.querySelector('img')).toBeNull();
  });

  it('starts a separate conversation with New chat', async () => {
    fetchMock.mockImplementation(async () => sse(textReply('Hello there')));
    const { element, button, send, sees } = await setUp();
    await send('Hi');
    await sees('Hello there');
    button('New chat')!.click();
    await vi.waitFor(() => expect(element.textContent).not.toContain('Hello there'));
    await send('Hi');
    await sees('Hello there');
    expect(sentBody(1).id).not.toBe(sentBody(0).id);
  });
});
