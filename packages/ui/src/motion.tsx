import { MotionConfig, type Transition } from 'motion/react';
import type { ReactNode } from 'react';
import { usePreferences } from './preferences/store';

/** The few movements the product uses. Short and soft: motion confirms, it never performs. */
export const transitions = {
  /** Panels and the sidebar. */
  panel: { type: 'spring', stiffness: 420, damping: 40, mass: 0.9 },
  /** A page arriving. */
  page: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
  /** Small things: a list row, a badge. */
  quick: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
} satisfies Record<string, Transition>;

const REDUCED_MOTION = { system: 'user', full: 'never', reduced: 'always', off: 'always' } as const;

/**
 * Applies the person's motion choice to every animation from the motion
 * library. CSS animations read the same choice from <html data-motion>.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  const { preferences } = usePreferences();
  return (
    <MotionConfig
      reducedMotion={REDUCED_MOTION[preferences.motion]}
      transition={preferences.motion === 'off' ? { duration: 0 } : transitions.quick}
    >
      {children}
    </MotionConfig>
  );
}
