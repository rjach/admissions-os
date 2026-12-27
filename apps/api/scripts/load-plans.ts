/**
 * Loads the price list into a staging or production database. The prices are
 * the founder's decision and come from a file with the shape of
 * plans.draft.json, never from code. Safe to run again: a plan with the same
 * code is updated. Every plan written is recorded in the admin audit log under
 * the platform owner who ran it, in the same transaction.
 *
 * Asks for that owner's email on standard input, not as an argument, which
 * would end up in shell history and process lists.
 *
 *   node dist/scripts/load-plans.js /tmp/plans.json        (inside the API image)
 *   pnpm --filter @aos/api plans:load /path/to/plans.json  (on this machine)
 */
import { createInterface } from 'node:readline/promises';
import { EmailSchema } from '@aos/shared';
import { loadEnv } from '../src/config/env';
import { createDatabase } from '../src/platform/db/database';
import { planValues, readPlanFile } from './plan-seeds';

const AUDIT_ACTION = 'plan.load';
// Platform audit events need a request ID; a script run has none.
const SCRIPT_REQUEST_ID = 'script:load-plans';
const USAGE = 'Usage: load-plans <path to the plans JSON file>';

async function askOwnerEmail(): Promise<string> {
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const email = EmailSchema.safeParse(await reader.question('Your platform owner email: '));
    if (!email.success) throw new Error('That is not a valid email address.');
    return email.data;
  } finally {
    reader.close();
  }
}

async function main(): Promise<void> {
  const path = process.argv[2];
  if (!path) throw new Error(USAGE);
  const file = readPlanFile(path);
  const env = loadEnv(process.env);
  const email = await askOwnerEmail();
  const db = createDatabase(env.DATABASE_URL);
  try {
    const owner = await db.adminAuth.platformStaff.findUnique({
      where: { email },
      select: { id: true, roles: true, status: true },
    });
    if (owner?.status !== 'active' || !owner.roles.includes('platform_owner')) {
      throw new Error('No active platform owner has that email.');
    }
    await db.admin.$transaction(async (transaction) => {
      for (const plan of file.plans) {
        const values = planValues(plan, file._source);
        const written = await transaction.plan.upsert({
          where: { code: plan.code },
          create: values,
          update: values,
          select: { id: true },
        });
        await transaction.platformAuditEvent.create({
          data: {
            staffId: owner.id,
            action: AUDIT_ACTION,
            targetType: 'plan',
            targetId: written.id,
            reason: file._source,
            requestId: SCRIPT_REQUEST_ID,
          },
          select: { id: true },
        });
      }
    });
    process.stdout.write(`Plans loaded: ${file.plans.map((plan) => plan.code).join(', ')}\n`);
  } finally {
    await db.disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  process.stderr.write(`Could not load the plans: ${message}\n`);
  process.exit(1);
});
