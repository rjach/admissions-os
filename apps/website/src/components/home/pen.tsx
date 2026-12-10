/**
 * Pen strokes for the illustrations, in the illustration's own coordinates. Each is drawn the
 * way a hand would: the loop does not close neatly and overshoots its start.
 */

// A loop around the origin with a radius of about 1, starting top left and going clockwise.
const LOOP: [string, number, number][] = [
  ['M', -0.72, -0.62],
  ['C', -0.2, -1.03],
  ['', 0.72, -0.98],
  ['', 0.95, -0.38],
  ['C', 1.14, 0.2],
  ['', 0.52, 0.93],
  ['', -0.12, 0.98],
  ['C', -0.72, 1.02],
  ['', -1.08, 0.5],
  ['', -0.98, -0.08],
  ['C', -0.9, -0.6],
  ['', -0.38, -0.93],
  ['', 0.22, -0.9],
  ['C', 0.5, -0.88],
  ['', 0.74, -0.78],
  ['', 0.92, -0.58],
];

function loopPath(cx: number, cy: number, rx: number, ry: number): string {
  return LOOP.map(
    ([command, x, y]) => `${command}${(cx + x * rx).toFixed(1)} ${(cy + y * ry).toFixed(1)}`,
  ).join(' ');
}

/** A pen loop around a region. `order` staggers when it is drawn. */
export function PenLoop({
  cx,
  cy,
  rx,
  ry,
  order = 1,
  onDesk = false,
}: {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  order?: number;
  onDesk?: boolean;
}) {
  return (
    <path
      className={`pen pen-draw pen-order-${order}${onDesk ? ' on-desk' : ''}`}
      pathLength="1"
      d={loopPath(cx, cy, rx, ry)}
    />
  );
}

/** A circled number, the way a reviewer numbers the things to look at. */
export function PenNumber({
  x,
  y,
  n,
  order = 1,
  onDesk = false,
}: {
  x: number;
  y: number;
  n: number;
  order?: number;
  onDesk?: boolean;
}) {
  return (
    <g className={`pen-write pen-order-${order}`}>
      <path className={`pen${onDesk ? ' on-desk' : ''}`} d={loopPath(x, y, 11, 10.5)} />
      <text
        x={x}
        y={y + 6.5}
        textAnchor="middle"
        className={`d-hand d-hand-number${onDesk ? ' on-desk' : ''}`}
      >
        {n}
      </text>
    </g>
  );
}
