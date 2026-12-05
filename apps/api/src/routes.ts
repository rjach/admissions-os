import { healthRoute, readyRoute } from './platform/http/health';
import type { RegisteredRoute } from './platform/http/route';

/**
 * Every route the API serves. A module adds its routes here by exporting a
 * list from its index.ts. Nothing is served that is not in this list.
 */
export const routes: readonly RegisteredRoute[] = [healthRoute, readyRoute];
