/**
 * Development seed: the draft plans, a synthetic consultancy, its first
 * branch, and an owner invite. Prints the invite link. Safe to run again: it reuses the
 * organisation and branch and issues a fresh invite (an older link stops
 * working). Refuses to run in production or against a database that is
 * not local.
 *
 *   pnpm --filter @aos/api seed:dev
 */
import { loadEnv } from '../src/config/env';
import { assertLocalDatabase } from '../src/config/local-database';
import { inviteMember } from '../src/modules/members';
import { runWithContext, type Actor } from '../src/platform/context';
import { createDatabase, type Database } from '../src/platform/db/database';
import { seedDraftPlans } from './plan-seeds';

const ORGANISATION = {
  name: 'Synthetic Consultancy',
  slug: 'synthetic-consultancy',
  countryCode: 'NP',
};
const BRANCH_NAME = 'Main branch';
const OWNER = { email: 'owner@synthetic.invalid', name: 'Synthetic Owner' };
// The seed is not a person. Its context needs a user ID; nothing is written under it.
const SEED_USER_ID = '000000000000000000000000';

async function ensureOrganisation(db: Database): Promise<string> {
  const existing = await db.global.organisation.findUnique({
    where: { slug: ORGANISATION.slug },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await db.global.organisation.create({ data: ORGANISATION, select: { id: true } });
  return created.id;
}

async function ensureBranch(db: Database, orgId: string): Promise<void> {
  const existing = await db.tenant.branch.findFirst({
    where: { name: BRANCH_NAME },
    select: { id: true },
  });
  if (!existing) await db.tenant.branch.create({ data: { orgId, name: BRANCH_NAME } });
}

async function ownerIsActive(db: Database): Promise<boolean> {
  const user = await db.global.user.findUnique({
    where: { email: OWNER.email },
    select: { id: true },
  });
  if (!user) return false;
  const membership = await db.tenant.membership.findFirst({
    where: { userId: user.id },
    select: { status: true },
  });
  return membership?.status === 'active';
}

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  if (env.NODE_ENV === 'production') {
    throw new Error('The development seed never runs with NODE_ENV=production.');
  }
  assertLocalDatabase(env.DATABASE_URL);
  const db = createDatabase(env.DATABASE_URL);
  try {
    const planCount = await seedDraftPlans(db);
    process.stdout.write(
      `Draft plans written: ${String(planCount)} (prices are drafts, see scripts/plans.draft.json)\n`,
    );
    const seededOrgId = await ensureOrganisation(db);
    const actor: Actor = { userId: SEED_USER_ID, orgId: seededOrgId, role: 'owner', branchIds: [] };
    const message = await runWithContext({ requestId: 'seed-dev', actor }, async () => {
      await ensureBranch(db, seededOrgId);
      if (await ownerIsActive(db)) {
        return `The owner ${OWNER.email} has already accepted. Sign in with that email.\n`;
      }
      const invite = await db.tenant.$transaction((transaction) =>
        inviteMember(
          transaction,
          db.directory,
          { orgId: seededOrgId, userId: null },
          { ...OWNER, role: 'owner', branchIds: [] },
          { now: new Date(), webOrigin: env.WEB_ORIGIN },
        ),
      );
      return `Owner invite for ${OWNER.email} (valid 7 days):\n${invite.inviteUrl}\n`;
    });
    process.stdout.write(`Organisation "${ORGANISATION.name}" (${seededOrgId})\n${message}`);
  } finally {
    await db.disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`Seed failed: ${error instanceof Error ? error.message : 'unknown'}\n`);
  process.exit(1);
});
