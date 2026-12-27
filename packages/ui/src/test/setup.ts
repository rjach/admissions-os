import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// The unit test config has no SVG component transform; the loading tile is decorative.
vi.mock('../brand/loader-tile.svg?react', () => ({ default: () => null }));

afterEach(() => cleanup());
