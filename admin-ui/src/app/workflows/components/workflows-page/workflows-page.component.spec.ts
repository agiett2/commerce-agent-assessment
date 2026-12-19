import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StoreService } from '../../../store/services/store.service';
import { WorkflowsPage } from './workflows-page.component';

describe('WorkflowsPage', () => {
  beforeEach(() => {
    localStorage.clear();
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: StoreService,
          useValue: { orders: { hasValue: () => false, value: signal([]) } },
        },
      ],
    });
  });

  async function setUp() {
    const fixture = TestBed.createComponent(WorkflowsPage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const cards = () =>
      [...element.querySelectorAll('app-step-card')].map((card) =>
        card.textContent?.replace(/\s+/g, ' ').trim(),
      );
    const sentences = () =>
      [...element.querySelectorAll('.sentence')].map((sentence) => sentence.textContent);
    const click = async (selector: string, text?: string) => {
      const target = [...element.querySelectorAll<HTMLElement>(selector)].find(
        (candidate) => text === undefined || candidate.textContent?.includes(text),
      );
      target!.click();
      await fixture.whenStable();
    };
    const type = async (selector: string, value: string) => {
      const input = element.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };
    return { element, cards, sentences, click, type };
  }

  it('shows each step as a sentence, with data as names', async () => {
    const { element, sentences } = await setUp();
    expect(sentences()).toContain('Cancel order Order number');
    expect(sentences()).toContain('Email Customer email: “Your order Order number was cancelled”');
    const chips = [...element.querySelectorAll('.sentence .data')].map((chip) => chip.textContent);
    expect(chips).toContain('Order total');
    expect(element.querySelector('.sentence')?.textContent).not.toContain('{{');
  });

  it('adds a step from the picker and edits it in plain fields', async () => {
    const { element, cards, click, type } = await setUp();
    await click('[aria-label="Add a step here"]');
    await type('input[aria-label="Search step types"]', 'wait');
    await click('.option', 'Wait');
    expect(cards()[1]).toContain('Wait 24 hours');
    await type('#field-hours', '6');
    expect(cards()[1]).toContain('Wait 6 hours');
    expect(element.querySelector('h3')?.textContent).toContain('Wait');
  });

  it('flags missing details and keeps the workflow off until they are filled in', async () => {
    const { element, cards, click, type } = await setUp();
    await click('[aria-label="Add a step here"]');
    await type('input[aria-label="Search step types"]', 'email');
    await click('.option', 'Send an email');
    expect(cards()[1]).toContain('Needs details');
    expect(element.querySelector<HTMLButtonElement>('[role="switch"]')!.disabled).toBe(true);
    await type('#field-subject', 'Hello');
    expect(element.querySelector<HTMLButtonElement>('[role="switch"]')!.disabled).toBe(false);
  });

  it('summarises the test run with the example order', async () => {
    const { element, click } = await setUp();
    await click('[role="tab"]', 'Test run');
    expect(element.querySelector('app-test-run-panel h3')?.textContent).toBe(
      '4 steps run, 1 waits for approval, 1 skipped',
    );
  });
});
