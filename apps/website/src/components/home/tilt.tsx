'use client';

import { useEffect, useRef, type ReactNode } from 'react';

const MAX_TILT_DEGREES = 7;
const CAN_TILT = '(hover: hover) and (prefers-reduced-motion: no-preference)';

/**
 * Leans its content toward the pointer, like a desk seen from a slightly different seat.
 * It sets two custom properties through the style object, which the Content-Security-Policy
 * allows; the stylesheet turns them into the 3D rotation.
 */
export function Tilt({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !window.matchMedia(CAN_TILT).matches) return;
    let frame = 0;

    function lean(x: number, y: number) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        element?.style.setProperty('--tilt-x', (-y * MAX_TILT_DEGREES).toFixed(2));
        element?.style.setProperty('--tilt-y', (x * MAX_TILT_DEGREES).toFixed(2));
      });
    }
    function onPointerMove(event: PointerEvent) {
      if (!element) return;
      const box = element.getBoundingClientRect();
      lean(
        (event.clientX - box.left) / box.width - 0.5,
        (event.clientY - box.top) / box.height - 0.5,
      );
    }
    function onPointerLeave() {
      lean(0, 0);
    }

    element.addEventListener('pointermove', onPointerMove, { passive: true });
    element.addEventListener('pointerleave', onPointerLeave);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
