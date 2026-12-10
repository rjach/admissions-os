/**
 * Small pen sketches for the home page: one for each stop on a student's journey, the paper
 * plane at the end of it, the three free tools and the folder on the closing desk mat.
 */

const JOURNEY_SKETCHES = {
  enquiry: [
    'M6 9c9-2.6 19-2.8 28-.4 2.4 5.2 2.6 10.8.4 16.2-4.8 1.6-9.8 2-14.8 1.9l-8.2 7 .9-7.7c-2.2-.3-4.3-.8-6.3-1.5C3.6 19.8 3.8 14.2 6 9z',
    'M13.5 17.5h.6M20 17.5h.6M26.5 17.5h.6',
  ],
  invite: [
    'M10 5.2c6.8-1 13.5-1 20.2-.2.9 10 .9 20-.1 30-6.7.9-13.5.9-20.2.1-.9-10-.9-19.9.1-29.9z',
    'M14.5 12h11M14.5 17h8',
    'M13.5 28.5c2.5-4 4.6-5.3 5.6-3.4s-1.7 5.2.2 5.2 3.7-4.9 5.8-4.9.9 3.7 3.2 2.9',
  ],
  documents: [
    'M12 4.3c5.3-.8 10.7-.8 16-.1.9 10.6.9 21.2 0 31.8-5.3.7-10.7.7-16 0-.9-10.6-.9-21.2 0-31.7z',
    'M20 26.5V13.5M14.8 18.7 20 13.5l5.2 5.2',
    'M17.8 32h4.4',
  ],
  application: [
    'M9 5.2c7.3-1 14.7-1 22-.1.9 10 .9 20 0 30-7.3.8-14.7.8-22 0-.9-10-.9-20 0-29.9z',
    'M20 10.5c-4 0-7 3-7 6.8s3 6.7 7 6.7 7-2.9 7-6.7-3-6.8-7-6.8z',
    'M13 17.3h14M20 10.5c-2.8 4.3-2.8 9.2 0 13.5M20 10.5c2.8 4.3 2.8 9.2 0 13.5',
    'M14.5 30h11',
  ],
  enrolment: [
    'M3.5 15.2 20 8l16.5 7.2L20 22.5z',
    'M10.8 18.8v8c5.4 4.4 13 4.4 18.4 0v-8',
    'M36.5 15.2v9.5',
  ],
};

export type JourneySketchName = keyof typeof JOURNEY_SKETCHES;

/** One stop on the journey, drawn in pen. */
export function JourneySketch({ name }: { name: JourneySketchName }) {
  return (
    <svg className="sketch" viewBox="0 0 40 40" aria-hidden="true">
      {JOURNEY_SKETCHES[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** A paper plane in pen, in a 44 by 40 box. */
export const PLANE_PATHS = [
  'M3 19.5 41 3.5 27.5 37l-7-13.2z',
  'M20.5 23.8 41 3.5',
  'M20.5 23.8l-2.2 9.7 5.4-5',
];

/** The paper plane that leaves at the end of the journey. */
export function PaperPlane() {
  return (
    <svg className="sketch sketch-plane" viewBox="0 0 44 40" aria-hidden="true">
      {PLANE_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

const SELF_CHECK_ROWS = [
  { width: 78, answer: 'yes' },
  { width: 62, answer: 'yes' },
  { width: 84, answer: 'gap' },
  { width: 70, answer: 'yes' },
];

/** A notepad page of questions, one of them marked as a gap. */
export function SelfCheckArt() {
  return (
    <svg className="tool-art" viewBox="0 0 260 170" aria-hidden="true">
      <g filter="url(#paper-shadow)" transform="translate(40 14) rotate(-4)">
        <rect className="p-sheet p-under" x="3" y="4" width="140" height="150" rx="3" />
        <rect className="p-sheet p-warm" width="140" height="150" rx="3" />
        <rect className="np-binding" width="140" height="17" rx="3" />
        <path className="np-holes" d="M13 8.5h116" />
        <text x="16" y="38" className="d-label">
          Question 12 of 20
        </text>
        {SELF_CHECK_ROWS.map((row, index) => (
          <g key={row.width} transform={`translate(0 ${58 + index * 24})`}>
            <rect className="p-bar" x="16" y="-6" width={row.width} height="5" rx="1" />
            {row.answer === 'yes' ? (
              <path className="pen" d="M106-4c2.2 1.6 3.6 3.5 4.8 5.9 2.8-5.9 7-11.8 13.3-16" />
            ) : (
              <path
                className="pen"
                d="M107-10c3.4 3 6.8 6.4 10.6 10.2M118-10.4c-3.6 3.2-7 6.8-11.4 11.4"
              />
            )}
            <path className="p-rule" d="M16 8h108" />
          </g>
        ))}
      </g>
      <text x="204" y="122" className="d-hand on-desk">
        a gap
      </text>
      <path className="pen on-desk" d="M199 114c-8-3-16-3-24 0" />
      <path className="pen on-desk" d="M185 106c-4 2-7 5-10 8 3 3 7 5 11 6" />
    </svg>
  );
}

const CALCULATOR_KEYS = [0, 1, 2, 3].flatMap((row) =>
  [0, 1, 2, 3].map((column) => ({ row, column })),
);
const LAST_KEY_INDEX = CALCULATOR_KEYS.length - 1;

/** A desk calculator with keys that stand up from its face. */
export function CalculatorArt() {
  return (
    <svg className="tool-art" viewBox="0 0 260 170" aria-hidden="true">
      <g filter="url(#paper-shadow)" transform="translate(106 6) rotate(5)">
        <rect className="cb-edge" y="5" width="122" height="156" rx="13" />
        <rect className="cb-board" width="122" height="156" rx="13" />
        <rect className="calc-screen" x="12" y="12" width="98" height="38" rx="5" />
        <text x="19" y="28" className="d-label">
          AUD
        </text>
        <text x="19" y="42" className="d-label">
          NPR
        </text>
        <rect className="calc-digits" x="58" y="21" width="44" height="7" rx="1.5" />
        <rect className="calc-digits" x="46" y="35" width="56" height="7" rx="1.5" />
        {CALCULATOR_KEYS.map((key, index) => (
          <g
            key={`${key.row}-${key.column}`}
            transform={`translate(${12 + key.column * 25.5} ${60 + key.row * 23})`}
          >
            <rect
              className={
                index === LAST_KEY_INDEX ? 'calc-key-edge calc-key-edge-go' : 'calc-key-edge'
              }
              y="3"
              width="21.5"
              height="16"
              rx="4"
            />
            <rect
              className={index === LAST_KEY_INDEX ? 'calc-key calc-key-go' : 'calc-key'}
              width="21.5"
              height="16"
              rx="4"
            />
          </g>
        ))}
      </g>
      <text x="22" y="62" className="d-hand on-desk">
        fees +
      </text>
      <text x="22" y="85" className="d-hand on-desk">
        living +
      </text>
      <text x="22" y="108" className="d-hand on-desk">
        travel
      </text>
    </svg>
  );
}

const TAPE_ROWS = [34, 46, 28, 40, 44, 30];
const TAPE_QUERY_ROW = 3;

/** A strip of adding-machine tape with one line queried by hand. */
export function TapeArt() {
  return (
    <svg className="tool-art" viewBox="0 0 260 170" aria-hidden="true">
      <g filter="url(#paper-shadow)" transform="translate(84 -6) rotate(-5)">
        <path
          className="p-sheet"
          d="M0 0h104v160l-8.7 7-8.7-7-8.6 7-8.7-7-8.7 7-8.6-7-8.7 7-8.7-7-8.6 7-8.7-7-8.6 7z"
        />
        {TAPE_ROWS.map((width, index) => (
          <g key={`${width}-${index}`} transform={`translate(0 ${36 + index * 20})`}>
            {index === TAPE_QUERY_ROW ? <path className="pen-highlight" d="M44-3h48" /> : null}
            <rect className="p-bar" x="12" y="-6" width="22" height="5" rx="1" />
            <rect
              className="p-bar tape-amount"
              x={92 - width}
              y="-6"
              width={width}
              height="5"
              rx="1"
            />
          </g>
        ))}
        <path className="p-rule p-rule-strong" d="M12 148h80" />
      </g>
      <text x="196" y="98" className="d-hand on-desk">
        paid?
      </text>
      <path className="pen on-desk" d="M190 92c-6 1-11 0-16-3" />
      <path className="pen on-desk" d="M183 82c-3 2-6 5-9 7 3 3 6 5 10 6" />
    </svg>
  );
}

/**
 * One student's file in its folder. On the home page it lies on the closing desk mat.
 *
 * @param className - How the drawing is sized and shadowed where it is used.
 */
export function FolderArt({ className = 'mat-art' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 380 320" aria-hidden="true">
      <g transform="translate(44 52) rotate(-7 150 120)">
        <path
          className="mat-folder-back"
          d="M0 34c0-5 3-8 8-8h78l12-22c2-3 4-4 8-4h92c4 0 6 1 8 4l12 22h64c5 0 8 3 8 8v196c0 5-3 8-8 8H8c-5 0-8-3-8-8z"
        />
        <g transform="translate(58 -24) rotate(9)">
          <rect className="mat-sheet" width="196" height="230" rx="2" />
          <rect className="mat-bar" x="18" y="20" width="92" height="6" rx="1" />
          <rect className="mat-bar" x="18" y="34" width="150" height="4" rx="1" />
          <rect className="mat-bar" x="18" y="44" width="128" height="4" rx="1" />
        </g>
        <g transform="translate(34 -8) rotate(3)">
          <rect className="mat-sheet mat-sheet-mid" width="206" height="230" rx="2" />
          <rect className="mat-photo" x="150" y="14" width="40" height="50" rx="1" />
          <circle className="mat-figure" cx="170" cy="33" r="8" />
          <path className="mat-figure" d="M154 64c1-11 7-16 16-16s15 5 16 16z" />
          <rect className="mat-bar" x="18" y="20" width="82" height="6" rx="1" />
          <rect className="mat-bar" x="18" y="34" width="112" height="4" rx="1" />
        </g>
        <g transform="translate(16 10) rotate(-3)">
          <rect className="mat-sheet mat-sheet-top" width="214" height="226" rx="2" />
          <rect className="mat-bar" x="18" y="18" width="70" height="6" rx="1" />
          <rect className="mat-bar" x="18" y="32" width="160" height="4" rx="1" />
          <path className="mat-note" d="M150 2h52v44l-9 9h-43z" />
        </g>
        <path
          className="mat-folder-front"
          d="M0 66c0-5 3-8 8-8h274c5 0 8 3 8 8v164c0 5-3 8-8 8H8c-5 0-8-3-8-8z"
        />
        <path className="mat-crease" d="M0 78h290" />
        <rect className="mat-label" x="26" y="98" width="158" height="58" rx="3" />
        <text x="38" y="120" className="d-mono mat-label-ref">
          ST-0142
        </text>
        <text x="38" y="145" className="d-hand mat-label-hand">
          one student file
        </text>
        <path className="mat-band" d="M236 58v180" />
      </g>
    </svg>
  );
}

/** The line of the hills behind Kathmandu and the snow on the tallest, in a 74 by 30 box. */
export const HILLS_PATHS = [
  'M2 27c5-5.5 9.5-10.8 14.5-16 2 2.2 3.8 4.6 5.6 7 3.8-5.6 7.3-10.9 11.2-16 4.2 6 8 12 12 18 1.9-2.6 3.9-5 6-7.2 5 5 9.6 9.8 14.2 14.7',
  'M29.8 7.5c1.2 1.7 2.3 2.9 3.6 3 1.3-.6 2.2-1.7 3-3.1',
];

/** The hills behind Kathmandu, for the sign-off in the footer. */
export function Hills() {
  return (
    <svg viewBox="0 0 74 30" aria-hidden="true">
      {HILLS_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
