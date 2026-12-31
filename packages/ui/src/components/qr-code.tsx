import { cn } from '../lib/cn';
import { QR_SIZE, qrMatrix } from '../lib/qr-matrix';

/** The clear border a scanner needs to find the code. */
const QUIET_ZONE = 4;
const VIEW_SIZE = QR_SIZE + QUIET_ZONE * 2;
/** Whole pixels per module keep every edge sharp for the camera. */
const PIXELS_PER_MODULE = 4;
const DRAWN_SIZE = VIEW_SIZE * PIXELS_PER_MODULE;

/** One path for every dark module, each run of them in a row drawn as one bar. */
function darkPath(matrix: boolean[][]): string {
  let path = '';
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      const start = x;
      while (row[x]) x += 1;
      if (x > start) path += `M${start} ${y}h${x - start}v1H${start}z`;
    }
  });
  return path;
}

/**
 * A QR code of a short link, drawn on this device: the link is sent nowhere.
 * Draws nothing when the link is too long, so always show the same thing as text beside it.
 */
export function QrCode({
  value,
  label,
  className,
}: {
  value: string;
  /** What scanning it does, for screen readers. */
  label: string;
  className?: string;
}) {
  const matrix = qrMatrix(value);
  if (!matrix) return null;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-QUIET_ZONE} ${-QUIET_ZONE} ${VIEW_SIZE} ${VIEW_SIZE}`}
      width={DRAWN_SIZE}
      height={DRAWN_SIZE}
      shapeRendering="crispEdges"
      className={cn('max-w-full', className)}
    >
      {/* Black on white in dark mode too: many scanners cannot read a light code on a dark ground. */}
      <rect x={-QUIET_ZONE} y={-QUIET_ZONE} width={VIEW_SIZE} height={VIEW_SIZE} fill="white" />
      <path d={darkPath(matrix)} fill="black" />
    </svg>
  );
}
