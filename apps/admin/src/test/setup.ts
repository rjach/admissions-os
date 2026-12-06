import '@testing-library/jest-dom/vitest';
import { fillJsdomGaps } from '@aos/ui/test';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Screen tests render the real router, and each route's code is compiled on
// first use. Under `pnpm check` the other workspaces' tests run in parallel and
// that first compile can take over a second, which is Testing Library's default.
configure({ asyncUtilTimeout: 5000 });

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => cleanup());

// jsdom has no scrolling; the router restores scroll position on navigation.
window.scrollTo = () => undefined;

fillJsdomGaps();
