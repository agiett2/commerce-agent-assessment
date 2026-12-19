import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { IOrder } from '../../store/models/store.model';
import { StoreService } from '../../store/services/store.service';
import type { IConditionStep } from '../models/workflow.model';
import { allSteps, findStep } from '../utils/workflow-tree.util';
import { STORAGE_KEY, WorkflowEditor } from './workflow-editor.service';

const ORDERS: IOrder[] = [
  {
    id: 'o1',
    orderNumber: 'ORD-1001',
    status: 'shipped',
    customerEmail: 'a@example.com',
    createdAt: '2026-01-01T00:00:00Z',
    lineItems: [{}],
    grandTotal: 20,
  },
  {
    id: 'o2',
    orderNumber: 'ORD-1002',
    status: 'pending',
    customerEmail: 'b@example.com',
    billingAddress: { firstName: 'jane', lastName: 'smith' },
    createdAt: '2026-01-01T00:00:00Z',
    lineItems: [{}, {}],
    grandTotal: 981.96,
  },
];

describe('WorkflowEditor', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: StoreService,
          useValue: { orders: { hasValue: () => true, value: signal(ORDERS) } },
        },
      ],
    });
  });

  const editor = () => TestBed.inject(WorkflowEditor);

  it('starts with the first template, tested on the first pending order', () => {
    const subject = editor();
    expect(subject.workflow().name).toBe('Follow up on stuck orders');
    expect(subject.triggerData()).toMatchObject({
      order: { number: 'ORD-1002', total: 981.96, items: 2, customer: { name: 'Jane Smith' } },
    });
    expect(subject.trace().find((entry) => entry.stepId === 'check_value')?.branch).toBe('yes');
  });

  it('adds a step and undoes and redoes it', () => {
    const subject = editor();
    subject.addStep('wait', 'root', 0);
    expect(subject.workflow().steps[0]).toMatchObject({ id: 'wait_1', type: 'wait' });
    expect(subject.selectedId()).toBe('wait_1');
    subject.undo();
    expect(findStep(subject.workflow().steps, 'wait_1')).toBeUndefined();
    expect(subject.selectedId()).toBe('trigger');
    subject.redo();
    expect(subject.workflow().steps[0].id).toBe('wait_1');
  });

  it('adds a step inside a branch', () => {
    const subject = editor();
    subject.addStep('email', { stepId: 'check_value', branch: 'yes' }, 1);
    const check = subject.workflow().steps[0] as IConditionStep;
    expect(check.yes.map((step) => step.id)).toEqual(['tell_sales', 'email_1']);
  });

  it('records typing as one undo step, on commit', () => {
    const subject = editor();
    subject.update((workflow) => (workflow.name = 'A'));
    subject.update((workflow) => (workflow.name = 'AB'));
    subject.commit();
    subject.undo();
    expect(subject.workflow().name).toBe('Follow up on stuck orders');
  });

  it('renames a step and the references to its results', () => {
    const subject = editor();
    subject.create(2);
    expect(subject.renameStep('transform', 'to_erp')).toBeUndefined();
    expect(JSON.stringify(subject.workflow())).not.toContain('steps.transform');
    expect(subject.workflow().steps[1]).toMatchObject({
      params: { body: '{{steps.to_erp.result}}' },
    });
    expect(subject.problemCount()).toBe(0);
  });

  it('refuses a step id that is taken or malformed', () => {
    const subject = editor();
    expect(subject.renameStep('tell_sales', 'cancel_order')).toContain('already used');
    expect(subject.renameStep('tell_sales', '2fast')).toContain('don’t start with a digit');
  });

  it('gives a duplicated condition and its inner steps new ids', () => {
    const subject = editor();
    subject.duplicateStep('check_value');
    const ids = allSteps(subject.workflow().steps).map((step) => step.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(8);
  });

  it('switches a workflow off when it gets a problem', () => {
    const subject = editor();
    subject.setEnabled(true);
    expect(subject.workflow().enabled).toBe(true);
    subject.change((workflow) => (workflow.trigger.params['hours'] = ''));
    expect(subject.workflow().enabled).toBe(false);
    subject.setEnabled(true);
    expect(subject.workflow().enabled).toBe(false);
  });

  it('keeps workflows in localStorage', () => {
    editor().create(1);
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { name: string }[];
    expect(saved.map((workflow) => workflow.name)).toEqual([
      'Follow up on stuck orders',
      'Confirm paid orders',
    ]);
  });

  it('takes JSON only when it has the shape of a workflow', () => {
    const subject = editor();
    expect(subject.replaceFromJson({ name: 'x' })).toContain('trigger.type');
    const edited = { ...subject.workflow(), name: 'From JSON', id: 'ignored' };
    expect(subject.replaceFromJson(edited)).toBeUndefined();
    expect(subject.workflow().name).toBe('From JSON');
    expect(subject.workflow().id).not.toBe('ignored');
  });
});
