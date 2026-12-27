import { cn } from '../lib/cn';
import LoaderTileSvg from './loader-tile.svg?react';

/*
 * The loading mark is the logo's own glyph at work: the bowl of the lowercase a
 * draws itself, the stem follows, and the destination point travels up to its
 * place. The movement lives in theme.css (`.aos-loader`). With motion reduced
 * the mark stands still and only the point breathes; with motion off it stands
 * still.
 */

/**
 * Work in progress, in the colour of the text around it: inside a pending
 * button, a field that is searching, or a menu item that is switching.
 * Hidden from screen readers; say what is happening in text.
 */
export function Loader({ className }: { className?: string }) {
  return (
    <svg
      data-slot="loader"
      viewBox="6.8 6.4 19.4 19.4"
      fill="none"
      aria-hidden="true"
      className={cn('aos-loader size-4 shrink-0', className)}
    >
      <g className="aos-loader-glyph">
        <circle
          className="aos-loader-bowl"
          cx="14"
          cy="18.5"
          r="5.2"
          pathLength={100}
          stroke="currentColor"
          strokeWidth="2.6"
        />
        <path
          className="aos-loader-stem"
          d="M19.2 13.5V24"
          pathLength={100}
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle className="aos-loader-dot" cx="23.5" cy="9" r="2.1" fill="currentColor" />
      </g>
    </svg>
  );
}

/** The whole logo tile at work: the illustration of a loading area. */
export function LoaderTile({ className }: { className?: string }) {
  return (
    <LoaderTileSvg
      data-slot="loader-tile"
      aria-hidden="true"
      className={cn('aos-loader size-10 shrink-0', className)}
    />
  );
}
