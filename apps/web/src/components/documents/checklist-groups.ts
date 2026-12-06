import type { ChecklistItemStatus, ChecklistItemView } from '@aos/shared';

/** The groups a file is read in: what needs a file, what waits for a reviewer, what is settled. */
export const CHECKLIST_GROUPS = [
  {
    id: 'needs_file',
    title: 'Needs a file',
    description: 'Missing, or returned with a reason the student can read.',
    statuses: ['missing', 'returned'],
  },
  {
    id: 'awaiting_review',
    title: 'Waiting for review',
    description: 'Uploaded and checked. A reviewer approves or returns each one.',
    statuses: ['uploaded', 'in_review'],
  },
  {
    id: 'settled',
    title: 'Settled',
    description: 'Approved, or marked not applicable with a reason.',
    statuses: ['approved', 'not_applicable'],
  },
] as const satisfies readonly {
  id: string;
  title: string;
  description: string;
  statuses: readonly ChecklistItemStatus[];
}[];

export type ChecklistGroupId = (typeof CHECKLIST_GROUPS)[number]['id'] | 'set_aside';

export interface ChecklistGroup {
  id: ChecklistGroupId;
  title: string;
  description: string;
  items: ChecklistItemView[];
}

const SET_ASIDE: Omit<ChecklistGroup, 'items'> = {
  id: 'set_aside',
  title: 'No longer asked for',
  description: 'A later build of the checklist does not require these. Their files are kept.',
};

/**
 * Sorts a checklist into its groups, keeping the API's order inside each.
 * Items a later build no longer requires go last, whatever their status.
 * Empty groups are left out.
 */
export function groupChecklist(items: readonly ChecklistItemView[]): ChecklistGroup[] {
  const current = items.filter((item) => item.inCurrentChecklist);
  const groups: ChecklistGroup[] = CHECKLIST_GROUPS.map((group) => ({
    id: group.id,
    title: group.title,
    description: group.description,
    items: current.filter((item) =>
      (group.statuses as readonly ChecklistItemStatus[]).includes(item.status),
    ),
  }));
  groups.push({ ...SET_ASIDE, items: items.filter((item) => !item.inCurrentChecklist) });
  return groups.filter((group) => group.items.length > 0);
}

/** How many current items are settled, for "8 of 12 settled". */
export function settledCount(items: readonly ChecklistItemView[]): {
  settled: number;
  total: number;
} {
  const current = items.filter((item) => item.inCurrentChecklist);
  const settled = current.filter(
    (item) => item.status === 'approved' || item.status === 'not_applicable',
  ).length;
  return { settled, total: current.length };
}
