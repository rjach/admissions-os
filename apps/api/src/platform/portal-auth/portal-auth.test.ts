import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../db/database';
import { SYNTHETIC } from '../../test/synthetic';
import { startPortalSignIn } from './portal-auth';
import { PortalCodeDeliveryError } from './portal-code-sender';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const ACCOUNT = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const NOW = new Date('2026-12-12T10:00:00.000Z');

function setup(definite: boolean) {
  const portalAccount = {
    findFirst: vi.fn().mockResolvedValue({
      id: ACCOUNT,
      studentId: 'cccccccccccccccccccccccc',
      email: SYNTHETIC.email,
      codeSentAt: [],
    }),
    update: vi.fn().mockResolvedValue({ id: ACCOUNT }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const db = { tenant: { portalAccount } } as unknown as Pick<Database, 'tenant'>;
  const sendCode = { send: vi.fn().mockRejectedValue(new PortalCodeDeliveryError(definite)) };
  const onCodeDeliveryFailure = vi.fn();
  return {
    portalAccount,
    sendCode,
    onCodeDeliveryFailure,
    deps: { db, clock: () => NOW, sendCode, onCodeDeliveryFailure },
  };
}

describe('portal code delivery failures', () => {
  it('stores the code and encrypted notification in one transaction when queued', async () => {
    const { portalAccount, deps } = setup(false);
    const transaction = { portalAccount };
    const runTransaction = vi.fn(async (work: (tx: typeof transaction) => Promise<unknown>) =>
      work(transaction),
    );
    const enqueueCodeInTransaction = vi.fn().mockResolvedValue(undefined);
    const queuedDeps = {
      ...deps,
      db: { tenant: { portalAccount, $transaction: runTransaction } } as unknown as Pick<
        Database,
        'tenant'
      >,
      sendCode: null,
      enqueueCodeInTransaction,
    };
    await startPortalSignIn(
      queuedDeps,
      { organisationId: ORG, email: SYNTHETIC.email },
      'request-queued',
    );
    expect(runTransaction).toHaveBeenCalledOnce();
    expect(enqueueCodeInTransaction).toHaveBeenCalledOnce();
    const queued = enqueueCodeInTransaction.mock.calls[0]?.[1] as { code: string } | undefined;
    expect(queued).toMatchObject({
      orgId: ORG,
      accountId: ACCOUNT,
      email: SYNTHETIC.email,
      expiresAt: new Date(NOW.getTime() + 10 * 60_000),
      previousCodeSentAt: [],
    });
    expect(queued?.code).toMatch(/^\d{6}$/);
  });

  it('clears a code and restores the send slot after a definite rejection', async () => {
    const { deps, portalAccount } = setup(true);
    // Resolves like an unknown address does: a failure must not show the account exists.
    await expect(
      startPortalSignIn(deps, { organisationId: ORG, email: SYNTHETIC.email }, 'request'),
    ).resolves.toBeUndefined();
    const issued = portalAccount.update.mock.calls.at(0)?.[0] as
      { data: { codeHash: string; codeExpiresAt: Date } } | undefined;
    const rollback = portalAccount.updateMany.mock.calls.at(0)?.[0] as
      | {
          where: { codeHash: string; codeExpiresAt: Date };
          data: { codeSentAt: Date[]; codeHash: null };
        }
      | undefined;
    expect(rollback?.where.codeHash).toBe(issued?.data.codeHash);
    expect(rollback?.where.codeExpiresAt).toEqual(issued?.data.codeExpiresAt);
    expect(rollback?.data).toMatchObject({ codeHash: null, codeSentAt: [] });
  });

  it('does not wait for a background send, so timing does not show the account exists', async () => {
    const { deps, portalAccount, sendCode } = setup(true);
    sendCode.send.mockReturnValue(new Promise(() => undefined));
    await startPortalSignIn(
      { ...deps, deliverSignInCodeInBackground: true },
      { organisationId: ORG, email: SYNTHETIC.email },
      'request',
    );
    expect(portalAccount.update).toHaveBeenCalledOnce();
  });

  it('keeps an uncertain code because a timed-out request may have delivered it', async () => {
    const { deps, portalAccount } = setup(false);
    // Resolves like an unknown address does: a failure must not show the account exists.
    await expect(
      startPortalSignIn(deps, { organisationId: ORG, email: SYNTHETIC.email }, 'request'),
    ).resolves.toBeUndefined();
    expect(portalAccount.updateMany).not.toHaveBeenCalled();
  });
});
