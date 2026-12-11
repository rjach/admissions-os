import '@testing-library/jest-dom/vitest';
import { fillJsdomGaps } from '@aos/ui/test';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { forgetOrganisation } from '@/lib/sign-in-place';

// Page tests render the real router; under `pnpm check` other workspaces run in parallel.
configure({ asyncUtilTimeout: 5000 });

// jsdom has no scrolling; the router restores scroll position on every navigation.
Object.defineProperty(window, 'scrollTo', { value: () => undefined, writable: true });

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // The remembered organisation lives in module memory, which tests share.
  forgetOrganisation();
});

fillJsdomGaps();
