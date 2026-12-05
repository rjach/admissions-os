import { z } from 'zod';
import { publicRoute } from './route';

const HealthSchema = z.object({ status: z.literal('ok') });

/** The process is up. Used by the container health check. */
export const healthRoute = publicRoute({
  method: 'GET',
  url: '/health',
  output: HealthSchema,
  handler: () => Promise.resolve({ status: 'ok' as const }),
});

/** The process is up and the database answers. Used before sending it traffic. */
export const readyRoute = publicRoute({
  method: 'GET',
  url: '/ready',
  output: HealthSchema,
  handler: async ({ db }) => {
    await db.ping();
    return { status: 'ok' as const };
  },
});
