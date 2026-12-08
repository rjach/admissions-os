import '@testing-library/jest-dom/vitest';
import { fillJsdomGaps } from '@aos/ui/test';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { forgetHeldInviteToken } from '@/lib/held-invite';

// jsdom has no scrolling; the router restores scroll position on every navigation.
Object.defineProperty(window, 'scrollTo', { value: () => undefined, writable: true });

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // The held invite lives in module memory, which tests share.
  forgetHeldInviteToken();
});

fillJsdomGaps();

// Screens and dialogs load lazily. Under a parallel run on a busy machine that can
// take longer than Testing Library's default one-second wait, so every find waits
// as long as the first render already did.
configure({ asyncUtilTimeout: 3000 });
