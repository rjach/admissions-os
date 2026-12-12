import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { Database } from '../src/platform/db/database';

/**
 * Plan files: plans.draft.json for local development, and the founder's price
 * file for staging and production (load-plans.ts). Prices are data: they live
 * in those files and in the database, never in module code.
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

export type PlanFile = z.infer<typeof PlanFileSchema>;

/**
 * Reads and validates a plan file.
 *
 * @param path - The file's path or URL
 * @throws ZodError when the file does not have the shape of plans.draft.json
 */
export function readPlanFile(path: string | URL): PlanFile {
  return PlanFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

/** The row written for one plan: the file's figures, its source note, and active. */
export function planValues(plan: PlanFile['plans'][number], sourceNote: string) {
  return { ...plan, sourceNote, active: true };
}

/**
 * Creates or updates every draft plan. Safe to run again.
 *
 * @returns How many plans were written
 */
export async function seedDraftPlans(db: Database): Promise<number> {
  const file = readPlanFile(new URL('./plans.draft.json', import.meta.url));
  for (const plan of file.plans) {
    const values = planValues(plan, file._source);
    await db.admin.plan.upsert({
      where: { code: plan.code },
      create: values,
      update: values,
      select: { id: true },
    });
  }
  return file.plans.length;
}
