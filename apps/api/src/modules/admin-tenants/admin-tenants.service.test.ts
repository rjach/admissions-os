import { describe, expect, it, vi } from 'vitest';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { restoreTenant, suspendTenant } from './admin-tenants.service';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';

function fakeDb(organisation: { id: string; status: string } | null) {
  const fakes = {
    organisation: {
      findUnique: vi.fn().mockResolvedValue(organisation),
      update: vi.fn().mockResolvedValue({ id: ORG }),
    },
  };
  return { db: fakes as unknown as AdminTransaction, fakes };
}

describe('suspendTenant', () => {
  it('suspends an active organisation and changes nothing else', async () => {
    const { db, fakes } = fakeDb({ id: ORG, status: 'active' });
    await expect(suspendTenant(db, ORG)).resolves.toEqual({
      organisationId: ORG,
      status: 'suspended',
    });
    expect(fakes.organisation.update).toHaveBeenCalledWith({
      where: { id: ORG },
      data: { status: 'suspended' },
      select: { id: true },
    });
  });

  it('refuses an organisation that is already suspended as a conflict', async () => {
    const { db, fakes } = fakeDb({ id: ORG, status: 'suspended' });
    await expect(suspendTenant(db, ORG)).rejects.toMatchObject({ code: 'conflict' });
    expect(fakes.organisation.update).not.toHaveBeenCalled();
  });

  it('answers not_found for an unknown organisation', async () => {
    const { db } = fakeDb(null);
    await expect(suspendTenant(db, ORG)).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('restoreTenant', () => {
  it('restores a suspended organisation', async () => {
    const { db, fakes } = fakeDb({ id: ORG, status: 'suspended' });
    await expect(restoreTenant(db, ORG)).resolves.toEqual({
      organisationId: ORG,
      status: 'active',
    });
    expect(fakes.organisation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'active' } }),
    );
  });

  it('refuses an organisation that is already active as a conflict', async () => {
    const { db, fakes } = fakeDb({ id: ORG, status: 'active' });
    await expect(restoreTenant(db, ORG)).rejects.toMatchObject({ code: 'conflict' });
    expect(fakes.organisation.update).not.toHaveBeenCalled();
  });

  it('answers not_found for an unknown organisation', async () => {
    const { db } = fakeDb(null);
    await expect(restoreTenant(db, ORG)).rejects.toMatchObject({ code: 'not_found' });
  });
});
