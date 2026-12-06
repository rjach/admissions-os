import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Database } from '../src/platform/db/database';

/**
 * Draft plans for local development, read from plans.draft.json. Prices are
 * data: they live in that file (sourced from marketing/02-pricing.md) and in
 * the database, never in module code.
 */

const PlanSeedSchema = z.strictObject({
  code: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  priceMinorUnits: z.number().int().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  interval: z.enum(['month', 'year']),
  includedSeats: z.number().int().positive().nullable(),
  includedFilesPerMonth: z.number().int().positive().nullable(),
});

const PlanFileSchema = z.strictObject({
  _source: z.string().min(1),
  plans: z.array(PlanSeedSchema).min(1),
});

/**
 * Creates or updates every draft plan. Safe to run again.
 *
 * @returns How many plans were written
 */
export async function seedDraftPlans(db: Database): Promise<number> {
  const file = PlanFileSchema.parse(
    JSON.parse(readFileSync(new URL('./plans.draft.json', import.meta.url), 'utf8')),
  );
  for (const plan of file.plans) {
    const values = { ...plan, sourceNote: file._source, active: true };
    await db.admin.plan.upsert({
      where: { code: plan.code },
      create: values,
      update: values,
      select: { id: true },
    });
  }
  return file.plans.length;
}
