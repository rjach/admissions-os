import { ChecklistItemSchema, type ChecklistItemView } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import { checklistItem } from '@/test/synthetic-records';
import { groupChecklist, settledCount } from './checklist-groups';

function item(id: string, overrides: Record<string, unknown>): ChecklistItemView {
  return ChecklistItemSchema.parse(checklistItem({ id, ...overrides }));
}

describe('groupChecklist', () => {
  it.each([
    ['missing', 'needs_file'],
    ['returned', 'needs_file'],
    ['uploaded', 'awaiting_review'],
    ['in_review', 'awaiting_review'],
    ['approved', 'settled'],
    ['not_applicable', 'settled'],
  ])('puts a %s item under %s', (status, group) => {
    expect(groupChecklist([item('a', { status })]).map((each) => each.id)).toEqual([group]);
  });

  it('puts an item no longer required last, whatever its status', () => {
    const groups = groupChecklist([
      item('a', { status: 'approved', inCurrentChecklist: false }),
      item('b', { status: 'missing' }),
    ]);
    expect(groups.map((group) => group.id)).toEqual(['needs_file', 'set_aside']);
  });

  it('leaves out empty groups', () => {
    expect(groupChecklist([])).toEqual([]);
  });
});

describe('settledCount', () => {
  it('counts approved and not applicable among current items only', () => {
    expect(
      settledCount([
        item('a', { status: 'approved' }),
        item('b', { status: 'not_applicable' }),
        item('c', { status: 'missing' }),
        item('d', { status: 'approved', inCurrentChecklist: false }),
      ]),
    ).toEqual({ settled: 2, total: 3 });
  });
});
