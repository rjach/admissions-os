import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useIdleSignOut } from './use-idle-sign-out';

const LIMIT = 10_000;

function Watcher({ onIdle }: { onIdle: () => void }) {
  useIdleSignOut(onIdle, LIMIT);
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useIdleSignOut', () => {
  it('leaves once the limit passes without activity', () => {
    const onIdle = vi.fn();
    render(<Watcher onIdle={onIdle} />);
    vi.advanceTimersByTime(LIMIT);
    expect(onIdle).toHaveBeenCalledOnce();
  });

  it('waits again after a touch', () => {
    const onIdle = vi.fn();
    render(<Watcher onIdle={onIdle} />);
    vi.advanceTimersByTime(LIMIT - 1000);
    fireEvent.pointerDown(window);
    vi.advanceTimersByTime(LIMIT - 1000);
    expect(onIdle).not.toHaveBeenCalled();
  });

  it('stops watching when the page closes', () => {
    const onIdle = vi.fn();
    const { unmount } = render(<Watcher onIdle={onIdle} />);
    unmount();
    vi.advanceTimersByTime(LIMIT * 2);
    expect(onIdle).not.toHaveBeenCalled();
  });
});
