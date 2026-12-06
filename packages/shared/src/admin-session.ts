import * as z from 'zod/mini';
import { PLATFORM_ROLES } from './admin-permissions';

/**
 * Who is signed in to the admin portal. In its own module because the portal
 * checks it before every signed-in screen, so it is in the first download;
 * the rest of the admin contracts load with the screens that use them.
 */
export const AdminSessionSchema = z.object({
  staff: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    roles: z.array(z.enum(PLATFORM_ROLES)),
  }),
});

export type AdminSession = z.infer<typeof AdminSessionSchema>;
