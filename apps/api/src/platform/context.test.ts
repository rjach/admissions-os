import { describe, expect, it } from 'vitest';
import { requireOrgId, runWithContext, TenantContextMissingError } from './context';

const ORG_A = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ORG_B = 'bbbbbbbbbbbbbbbbbbbbbbbb';

describe('requireOrgId', () => {
  it('reads the organisation of a staff actor', async () => {
    const orgId = await runWithContext(
      {
        requestId: 'r',
        actor: { userId: 'u', orgId: ORG_A, role: 'owner', branchIds: [] },
      },
      () => Promise.resolve(requireOrgId('test')),
    );
    expect(orgId).toBe(ORG_A);
  });

  it('reads the organisation of a student actor', async () => {
    const orgId = await runWithContext(
      {
        requestId: 'r',
        student: { kind: 'student', portalAccountId: 'p', studentId: 's', orgId: ORG_B },
      },
      () => Promise.resolve(requireOrgId('test')),
    );
    expect(orgId).toBe(ORG_B);
  });

  it('fails closed when nobody is acting', async () => {
    await expect(
      runWithContext({ requestId: 'r' }, () => Promise.resolve(requireOrgId('test'))),
    ).rejects.toBeInstanceOf(TenantContextMissingError);
  });
});
