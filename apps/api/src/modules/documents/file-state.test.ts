import { describe, expect, it } from 'vitest';
import { fileReviewStateOf, type FileFacts } from './file-state';

const base: FileFacts = {
  hasChecklist: true,
  undeterminedCount: 0,
  statusCounts: {},
  hasActiveApproval: false,
};

describe('fileReviewStateOf', () => {
  it.each<[string, Partial<FileFacts>, string]>([
    ['no checklist', { hasChecklist: false }, 'none'],
    ['an empty checklist', {}, 'none'],
    ['a missing document', { statusCounts: { approved: 3, missing: 1 } }, 'none'],
    ['a returned document', { statusCounts: { approved: 3, returned: 1 } }, 'none'],
    [
      'a document uploaded',
      { statusCounts: { approved: 3, uploaded: 1 } },
      'documents_awaiting_review',
    ],
    [
      'a document in review',
      { statusCounts: { in_review: 1, missing: 2 } },
      'documents_awaiting_review',
    ],
    [
      'every item settled',
      { statusCounts: { approved: 3, not_applicable: 1 } },
      'ready_for_approval',
    ],
    [
      'every item settled but a rule undecided',
      { statusCounts: { approved: 3 }, undeterminedCount: 1 },
      'none',
    ],
    ['an approved file', { statusCounts: { approved: 3 }, hasActiveApproval: true }, 'approved'],
    [
      'an approved file with a new upload',
      { statusCounts: { approved: 2, uploaded: 1 }, hasActiveApproval: true },
      'documents_awaiting_review',
    ],
  ])('reads %s as %s', (_label, facts, expected) => {
    expect(fileReviewStateOf({ ...base, ...facts })).toBe(expected);
  });
});
