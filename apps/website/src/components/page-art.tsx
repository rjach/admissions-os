import { type ReactNode } from 'react';
import { PenLoop } from './home/pen';
import { CalculatorArt, HILLS_PATHS, PLANE_PATHS, SelfCheckArt, TapeArt } from './home/sketches';

/**
 * Drawings for the inner pages: one object from the desk beside each page heading, and the two
 * tool drawings the home page does not use. They are decoration and hidden from screen readers.
 * Handwriting in them repeats what the page already says. It never adds a claim or a figure.
 */

function HeadArt({ children }: { children: ReactNode }) {
  return (
    <svg className="head-art" viewBox="0 0 360 260" aria-hidden="true">
      {children}
    </svg>
  );
}

/** A tick made with the pen, starting at its left end. */
const HAND_TICK = 'M0 0c2.2 1.6 3.6 3.5 4.8 5.9 2.8-5.9 7-11.8 13.3-16';

const RULER_TICKS = Array.from({ length: 16 }, (_, index) => index);
const RULER_LONG_EVERY = 5;

/** Tools: a pot of them, each for one job. */
export function PenPotArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)">
        <ellipse className="o-darker" cx="170" cy="126" rx="52" ry="13" />
        <g transform="rotate(-10 150 126)">
          <rect className="p-warm" x="134" y="14" width="27" height="150" rx="2" />
          {RULER_TICKS.map((tick) => (
            <path
              key={tick}
              className="o-tick"
              d={`M134 ${24 + tick * 7}h${tick % RULER_LONG_EVERY === 0 ? 10 : 5.5}`}
            />
          ))}
        </g>
        <g transform="rotate(7 178 126)">
          <rect className="o-tea" x="171" y="46" width="14" height="110" />
          <rect className="o-tea-light" x="171" y="46" width="4.6" height="110" />
          <path className="o-wood" d="M171 46l7-21 7 21z" />
          <path className="o-darker" d="M175.6 32.2 178 25l2.4 7.2z" />
        </g>
        <g transform="rotate(21 200 126)">
          <rect className="o-pen" x="194" y="30" width="12" height="120" rx="6" />
          <rect className="pen-clip" x="201.5" y="36" width="3" height="36" rx="1.5" />
          <rect className="o-darker" x="194" y="76" width="12" height="2.5" />
        </g>
        <path className="o-light" d="M118 126a52 13 0 0 0 104 0v96a52 13 0 0 1-104 0z" />
        <path className="o-shade" d="M200 136.6a52 13 0 0 0 22-10.6v96a52 13 0 0 1-22 10.6z" />
        <path className="o-rim" d="M118 126a52 13 0 0 0 104 0" />
        <path className="o-shine" d="M131 150v64" />
        <g transform="translate(250 206) rotate(-14)">
          <rect className="p-sheet" width="44" height="19" rx="3.5" />
          <path
            className="o-mid"
            d="M3.5 0H15v19H3.5A3.5 3.5 0 0 1 0 15.5v-12A3.5 3.5 0 0 1 3.5 0z"
          />
        </g>
      </g>
      <path
        className="d-clip"
        transform="translate(62 196) rotate(-32)"
        d="M0 6v20a7 7 0 0 0 14 0V5a5 5 0 0 0-10 0v19a2.2 2.2 0 0 0 4.4 0V8"
      />
      <text x="246" y="104" className="d-hand on-desk">
        one job
      </text>
      <text x="246" y="127" className="d-hand on-desk">
        each
      </text>
      <path className="pen on-desk" d="M250 138c-4 9-10 14-19 17" />
      <path className="pen on-desk" d="M240 147c-3 3-6 6-9.5 8 3 1.6 6.5 2 10 1.6" />
    </HeadArt>
  );
}

/** Security: a locked drawer, and a tag on its key. */
export function CabinetArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(54 30)">
        <path className="o-mid" d="M0 14 16 0h212l16 14z" />
        <rect className="o-light" y="14" width="244" height="152" rx="3" />
        <rect className="o-inset" x="12" y="26" width="220" height="128" rx="4" />
        <rect className="o-metal" x="64" y="46" width="100" height="36" rx="3" />
        <rect className="p-sheet" x="68" y="50" width="92" height="28" rx="1.5" />
        <text className="d-label" x="114" y="67" textAnchor="middle">
          Student files
        </text>
        <rect className="o-deep" x="74" y="108" width="80" height="14" rx="7" />
        <path className="o-shine" d="M83 112.5h62" />
        <circle className="o-metal" cx="200" cy="62" r="11.5" />
        <circle className="o-metal-dark" cx="200" cy="62" r="6.5" />
        <path className="o-string" d="M200 84c-7 12 5 20-1 31" />
        <ellipse className="o-metal" cx="200" cy="72" rx="9.5" ry="12" />
        <circle className="o-metal-dark" cx="200" cy="79" r="3" />
        <g transform="translate(176 112) rotate(7)">
          <path className="p-warm" d="M9 0h28l9 9v47H0V9z" />
          <circle className="o-metal-dark" cx="23" cy="9" r="2.6" />
          <text className="d-hand art-hand-tag" x="23" y="38" textAnchor="middle">
            logged
          </text>
        </g>
      </g>
      <text x="62" y="238" className="d-hand on-desk">
        who opened it, and when
      </text>
    </HeadArt>
  );
}

const BINDER_TABS = ['Licence', 'Deposit', 'Agreement', 'Receipts', 'Reports'];
const TAB_TINTS = 3;

/** The 2083 rules: a binder with a tab for each duty. */
export function BinderArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(58 8) rotate(-4 96 104)">
        {BINDER_TABS.map((tab, index) => (
          <g key={tab} transform={`translate(172 ${16 + index * 35})`}>
            <rect className={`o-tab o-tab-${index % TAB_TINTS}`} width="74" height="28" rx="4" />
            <text className="d-label" x="18" y="17.5">
              {tab}
            </text>
          </g>
        ))}
        <rect className="p-under" x="10" y="5" width="174" height="198" rx="2" />
        <rect className="o-light" width="180" height="208" rx="7" />
        <path className="o-mid" d="M7 0h24v208H7a7 7 0 0 1-7-7V7a7 7 0 0 1 7-7z" />
        <circle className="o-metal" cx="15.5" cy="52" r="4.5" />
        <circle className="o-metal" cx="15.5" cy="156" r="4.5" />
        <rect className="p-sheet" x="52" y="34" width="108" height="78" rx="2" />
        <text className="art-year" x="66" y="70">
          2083
        </text>
        <text className="d-label" x="66" y="87">
          Consultancy rules
        </text>
        <rect className="p-bar" x="66" y="96" width="52" height="4" rx="1" />
      </g>
      <text x="92" y="248" className="d-hand on-desk">
        one tab for each duty
      </text>
    </HeadArt>
  );
}

/** Customers: a mount with nothing in it yet. */
export function EmptyFrameArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(52 36) rotate(-3 128 96)">
        <rect className="p-sheet" width="256" height="192" rx="3" />
        <rect className="pen ghost" x="42" y="28" width="172" height="100" rx="2" />
        <path
          className="o-dark"
          d="M34 20h20L34 40zM222 20h-20l20 20zM34 136h20L34 116zM222 136h-20l20-20z"
        />
        <text className="d-hand" x="128" y="85" textAnchor="middle">
          nothing here yet
        </text>
        <path className="p-rule" d="M42 160h172" />
        <text className="d-hand d-hand-small" x="44" y="157">
          on purpose
        </text>
      </g>
      <rect
        className="o-tape"
        x="150"
        y="24"
        width="66"
        height="20"
        rx="1"
        transform="rotate(-6 183 34)"
      />
    </HeadArt>
  );
}

/** For consultancies in Nepal: a postcard from the valley. */
export function PostcardArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(34 38) rotate(4 146 92)">
        <rect className="p-warm" width="292" height="184" rx="3" />
        <path className="p-rule" d="M152 18v148" />
        <g className="pen pen-scaled" transform="translate(14 50) scale(1.62)">
          {HILLS_PATHS.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        <circle className="pen pen-fine" cx="116" cy="40" r="9" />
        <text className="d-hand" x="18" y="150">
          built here
        </text>
        <rect className="o-stamp-box" x="236" y="18" width="40" height="48" rx="1" />
        <path
          className="pen pen-fine"
          d="M244 52c4.5-5.5 7.5-10 11-14.5 2 2.6 3.8 5 5.4 7.5 1.5-2 3-3.8 4.6-5.5 1.2 1.5 2.2 2.8 3 4"
        />
        <circle className="o-postmark" cx="214" cy="44" r="17" />
        <path
          className="o-postmark"
          d="M186 36c7-3 12 3 19 0s12 3 19 0 12 3 19 0M186 44c7-3 12 3 19 0s12 3 19 0 12 3 19 0M186 52c7-3 12 3 19 0s12 3 19 0 12 3 19 0"
        />
        <path className="p-rule" d="M170 106h106M170 130h106M170 154h106" />
        <text className="d-hand d-hand-small" x="172" y="102">
          your office,
        </text>
        <text className="d-hand d-hand-small" x="172" y="126">
          Kathmandu
        </text>
      </g>
    </HeadArt>
  );
}

function MiniFolder({ label }: { label: string }) {
  return (
    <>
      <path
        className="f-tab"
        d="M0 16c0-3 2-5 5-5h28l7-11h36l7 11h42c3 0 5 2 5 5v74c0 3-2 5-5 5H5c-3 0-5-2-5-5z"
      />
      <rect className="p-sheet" x="10" y="20" width="110" height="40" rx="1.5" />
      <path className="f-body" d="M0 32h130v58c0 3-2 5-5 5H5c-3 0-5-2-5-5z" />
      <path className="f-crease" d="M0 40h130" />
      <rect className="p-sheet" x="14" y="52" width="76" height="24" rx="2" />
      <text className="d-label" x="22" y="67">
        {label}
      </text>
    </>
  );
}

/** Sub-agent networks: one office hands a file to another, and only that file. */
export function SharedFoldersArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(14 112) rotate(-7)">
        <MiniFolder label="Sub-agent" />
      </g>
      <g filter="url(#paper-shadow)" transform="translate(212 36) rotate(6)">
        <MiniFolder label="Your office" />
      </g>
      <path className="pen pen-dashed on-desk" d="M92 104c18-34 54-54 104-50" />
      <path className="pen on-desk" d="M186 44c4 3.5 8 6.5 12 9.5-4.5 3-8.5 6.5-12 10.5" />
      <g filter="url(#paper-shadow)" transform="translate(118 50) rotate(15)">
        <rect className="p-sheet" width="44" height="56" rx="2" />
        <rect className="p-bar" x="7" y="9" width="22" height="4" rx="1" />
        <rect className="p-bar" x="7" y="20" width="30" height="3" rx="1" />
        <rect className="p-bar" x="7" y="28" width="26" height="3" rx="1" />
        <rect className="p-bar" x="7" y="36" width="30" height="3" rx="1" />
      </g>
      <text x="166" y="204" className="d-hand on-desk">
        only the students
      </text>
      <text x="166" y="228" className="d-hand on-desk">
        they submit
      </text>
    </HeadArt>
  );
}

function CupFromAbove({
  x,
  y,
  turn,
  spoon = false,
}: {
  x: number;
  y: number;
  turn: number;
  spoon?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <circle className="p-sheet" r="52" />
      <circle className="o-saucer-ring" r="39" />
      {spoon ? (
        <g transform="rotate(100)">
          <ellipse className="o-spoon" cx="-20" cy="41" rx="7.5" ry="4.8" />
          <rect className="o-spoon" x="-13.5" y="39.6" width="35" height="2.8" rx="1.4" />
        </g>
      ) : null}
      <rect className="p-sheet o-cup-edge" x="24" y="-6.5" width="27" height="13" rx="6.5" />
      <circle className="p-sheet o-cup-edge" r="30" />
      <circle className="o-tea" r="25.5" />
      <path className="o-shine" d="M-17-10c4-7 10-10.5 17.5-11.5" />
    </g>
  );
}

/** A demo: tea for two, and half an hour. */
export function TeaForTwoArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)">
        <CupFromAbove x={106} y={84} turn={24} spoon />
        <CupFromAbove x={252} y={122} turn={-150} />
      </g>
      <g filter="url(#paper-shadow)" transform="translate(30 166) rotate(-5)">
        <rect className="p-warm" width="136" height="64" rx="2" />
        <text className="d-label" x="14" y="21">
          Demo
        </text>
        <path className="p-rule" d="M14 28h108" />
        <text className="d-hand" x="14" y="51">
          30 minutes
        </text>
      </g>
      <text x="186" y="226" className="d-hand on-desk">
        your office, or online
      </text>
    </HeadArt>
  );
}

type InvoiceMark = 'tick' | 'included' | 'never';

const INVOICE_ROWS: { label: string; mark: InvoiceMark; strike: number }[] = [
  { label: 'One office, one month', mark: 'tick', strike: 0 },
  { label: 'Staff seats', mark: 'included', strike: 0 },
  { label: 'Fee per visa', mark: 'never', strike: 70 },
  { label: 'Charge to students', mark: 'never', strike: 104 },
];

function InvoiceRowMark({ mark }: { mark: InvoiceMark }) {
  if (mark === 'tick') return <path className="pen" transform="translate(160 -6)" d={HAND_TICK} />;
  return (
    <text className="d-hand art-hand-row" x="180" y="1" textAnchor="end">
      {mark}
    </text>
  );
}

/** Pricing: what is on the invoice, and the two lines that never will be. */
export function InvoiceArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(82 10) rotate(-4 98 118)">
        <rect className="p-under" x="4" y="5" width="196" height="232" rx="3" />
        <rect className="p-sheet" width="196" height="232" rx="3" />
        <rect className="np-binding" width="196" height="18" rx="3" />
        <path className="np-holes" d="M14 9h170" />
        <text className="d-title" x="16" y="46">
          INVOICE
        </text>
        <text className="d-mono d-ref" x="180" y="46" textAnchor="end">
          INV-0007
        </text>
        <path className="p-rule p-rule-strong" d="M16 56h164" />
        {INVOICE_ROWS.map((row, index) => (
          <g key={row.label} transform={`translate(0 ${82 + index * 34})`}>
            <text className="cb-item" x="16" y="0">
              {row.label}
            </text>
            {row.strike > 0 ? (
              <path
                className="pen"
                d={`M13 -3.5c${row.strike / 3}-2.5 ${(row.strike * 2) / 3} 2 ${row.strike + 6} -1`}
              />
            ) : null}
            <InvoiceRowMark mark={row.mark} />
            <path className="p-rule" d="M16 12h164" />
          </g>
        ))}
        <text className="d-label" x="16" y="216">
          Per office
        </text>
        <rect className="p-bar tape-amount" x="124" y="208" width="56" height="7" rx="1" />
      </g>
    </HeadArt>
  );
}

const NOTEBOOK_RINGS = Array.from({ length: 10 }, (_, index) => index);
const NOTE_LINES = [112, 96, 118, 104, 88, 110, 72];
const SOURCE_LINES = [74, 92, 66];

/** Guides and notes: the answer first, then where it came from. */
export function NotebookArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(28 34) rotate(-3 152 96)">
        <rect className="o-dark" x="-5" y="-5" width="314" height="202" rx="7" />
        <rect className="p-sheet" width="149" height="192" rx="2" />
        <rect className="p-sheet" x="155" width="149" height="192" rx="2" />
        <rect className="d-gutter" x="137" width="12" height="192" />
        <rect className="d-gutter" x="155" width="12" height="192" />
        <text className="d-hand" x="16" y="36">
          answer first
        </text>
        {NOTE_LINES.map((width, index) => (
          <rect
            key={`${width}-${index}`}
            className="p-bar"
            x="16"
            y={54 + index * 18}
            width={width}
            height="5"
            rx="1"
          />
        ))}
        <text className="d-label" x="176" y="30">
          Sources
        </text>
        {SOURCE_LINES.map((width, index) => (
          <g key={width} transform={`translate(176 ${56 + index * 26})`}>
            <path className="pen" transform="scale(0.72)" d={HAND_TICK} />
            <rect className="p-bar" x="22" y="-4" width={width} height="5" rx="1" />
          </g>
        ))}
        <text className="d-label" x="176" y="146">
          Checked on
        </text>
        <path className="pen-highlight" d="M178 161h62" />
        <rect className="p-bar tape-amount" x="176" y="158" width="66" height="6" rx="1" />
        {NOTEBOOK_RINGS.map((ring) => (
          <rect
            key={ring}
            className="o-ring"
            x="141"
            y={11 + ring * 18.6}
            width="22"
            height="5.5"
            rx="2.75"
          />
        ))}
        <path className="o-ribbon" d="M268-5h13v216l-6.5-9-6.5 9z" />
      </g>
    </HeadArt>
  );
}

const CLAUSES: [number, number][] = [
  [120, 96],
  [126, 74],
  [110, 124],
];

/** Legal documents: read it before you sign it. `draft` stamps the page. */
export function AgreementArt({ draft = false }: { draft?: boolean }) {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(104 8) rotate(3 94 120)">
        <rect className="p-under" x="4" y="5" width="188" height="240" rx="2" />
        <rect className="p-sheet" width="188" height="240" rx="2" />
        <rect className="p-bar tape-amount" x="22" y="26" width="92" height="7" rx="1" />
        {CLAUSES.map(([first, second], index) => (
          <g key={first} transform={`translate(22 ${60 + index * 40})`}>
            <text className="d-label d-mono" y="5.5">
              {index + 1}.
            </text>
            <rect className="p-bar" x="18" width={first} height="5" rx="1" />
            <rect className="p-bar" x="18" y="12" width={second} height="5" rx="1" />
          </g>
        ))}
        <path className="p-rule p-rule-strong" d="M22 212h78M124 212h42" />
        <text className="d-label" x="22" y="224">
          Signature
        </text>
        <text className="d-label" x="124" y="224">
          Date
        </text>
        {draft ? (
          <g transform="translate(112 164) rotate(-13)">
            <rect className="o-stamp" x="-46" y="-17" width="92" height="34" rx="4" />
            <text className="o-stamp-text" y="6.5" textAnchor="middle">
              DRAFT
            </text>
          </g>
        ) : null}
        <path
          className="d-clip"
          transform="translate(146 -12)"
          d="M0 6v20a7 7 0 0 0 14 0V5a5 5 0 0 0-10 0v19a2.2 2.2 0 0 0 4.4 0V8"
        />
      </g>
      <text x="10" y="176" className="d-hand on-desk">
        read it
      </text>
      <text x="10" y="199" className="d-hand on-desk">
        before
      </text>
      <text x="10" y="222" className="d-hand on-desk">
        you sign
      </text>
      <path className="pen on-desk" d="M84 214c8 3 16 4 26 3" />
      <path className="pen on-desk" d="M101 209c3.5 2.5 6.5 5 9.5 8-3.5 2-6.5 4.5-9 7.5" />
    </HeadArt>
  );
}

/** Status: a desk bell nobody can ring yet. */
export function BellArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(40 56)">
        <ellipse className="o-darker" cx="90" cy="128" rx="86" ry="18" />
        <ellipse className="o-dark" cx="90" cy="121" rx="86" ry="18" />
        <path className="o-metal" d="M22 118c0-44 30-76 68-76s68 32 68 76c-20 9-116 9-136 0z" />
        <path
          className="o-metal-shade"
          d="M122 50c22 12 36 38 36 68-8 3.6-22 5.6-38 6.4 6-24 8-52 2-74.4z"
        />
        <path className="o-shine" d="M44 100c2-24 14-40 30-47" />
        <rect className="o-metal-dark" x="83" y="28" width="14" height="16" rx="2" />
        <ellipse className="o-dark" cx="90" cy="27" rx="13" ry="5.5" />
      </g>
      <g filter="url(#paper-shadow)" transform="translate(204 150) rotate(5)">
        <path className="p-under" d="M6 60 18 4h96l12 56z" />
        <path className="p-sheet" d="M0 60 12 0h108l12 60z" />
        <text className="d-hand art-hand-card" x="66" y="38" textAnchor="middle">
          not open yet
        </text>
      </g>
    </HeadArt>
  );
}

const SPIKE_SLIPS = [
  { y: 178, turn: 14 },
  { y: 166, turn: -20 },
  { y: 154, turn: 32 },
];
const TOP_SLIP = SPIKE_SLIPS.length - 1;

/** The changelog: finished work, on the spike. */
export function SpikeArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(70 14)">
        <ellipse className="o-darker" cx="92" cy="212" rx="64" ry="15" />
        <ellipse className="o-dark" cx="92" cy="206" rx="64" ry="15" />
        <path className="o-spike" d="M92 204V30" />
        {SPIKE_SLIPS.map((slip, index) => (
          <g key={slip.y} transform={`translate(92 ${slip.y}) scale(1 0.46) rotate(${slip.turn})`}>
            <rect
              className={index === TOP_SLIP ? 'p-sheet o-slip' : 'p-under o-slip'}
              x="-72"
              y="-46"
              width="144"
              height="92"
              rx="3"
            />
            <rect className="p-bar" x="-56" y="-30" width="52" height="8" rx="1" />
            <rect className="p-bar" x="-56" y="-10" width="98" height="6" rx="1" />
            <rect className="p-bar" x="-56" y="6" width="80" height="6" rx="1" />
          </g>
        ))}
        <path className="pen" transform="translate(112 152) rotate(-10) scale(0.9)" d={HAND_TICK} />
        <path className="o-spike" d="M92 152V30" />
        <path className="o-spike-tip" d="M90.4 31 92 13l1.6 18z" />
      </g>
      <text x="234" y="112" className="d-hand on-desk">
        done,
      </text>
      <text x="234" y="135" className="d-hand on-desk">
        then filed
      </text>
    </HeadArt>
  );
}

/** Not found: the folder is here, the page is not. */
export function MissingPageArt() {
  return (
    <HeadArt>
      <g transform="translate(60 40) rotate(-4 120 94)">
        <path
          className="f-tab"
          filter="url(#paper-shadow)"
          d="M0 30c0-4 3-7 7-7h66l10-19c2-3 4-4 7-4h60c4 0 6 1 7 4l10 19h66c4 0 7 3 7 7v150c0 4-3 7-7 7H7c-4 0-7-3-7-7z"
        />
        <g transform="translate(62 -22) rotate(9)">
          <rect className="pen on-desk ghost" width="118" height="150" rx="3" />
          <path className="pen on-desk ghost-line" d="M18 22h46M18 36h76" />
          <text className="d-hand d-hand-big on-desk" x="59" y="80" textAnchor="middle">
            ?
          </text>
        </g>
        <path
          className="f-body"
          d="M0 74c0-4 3-7 7-7h226c4 0 7 3 7 7v106c0 4-3 7-7 7H7c-4 0-7-3-7-7z"
        />
        <path className="f-crease" d="M0 84h240" />
      </g>
      <text x="196" y="250" className="d-hand on-desk">
        we looked twice
      </text>
    </HeadArt>
  );
}

function DateField({ value }: { value: string }) {
  return (
    <>
      <text className="d-label" x="16" y="76">
        Date of birth
      </text>
      <path className="pen-highlight" d="M16 93.5h64" />
      <text className="d-value" x="16" y="97">
        {value}
      </text>
    </>
  );
}

/** Document checks: the same date, written two ways on two documents. */
export function CompareArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(16 36) rotate(-5 76 92)">
        <rect className="p-warm" width="152" height="184" rx="2" />
        <rect className="p-frame" x="7" y="7" width="138" height="170" rx="1" />
        <rect className="p-bar tape-amount" x="16" y="24" width="84" height="7" rx="1" />
        <rect className="p-bar" x="16" y="44" width="110" height="4" rx="1" />
        <rect className="p-bar" x="16" y="54" width="92" height="4" rx="1" />
        <DateField value="11 Aug 2002" />
        <rect className="p-bar" x="16" y="118" width="104" height="4" rx="1" />
        <rect className="p-bar" x="16" y="128" width="72" height="4" rx="1" />
        <circle className="d-seal" cx="112" cy="150" r="15" />
        <circle className="d-seal" cx="112" cy="150" r="10.5" />
        <PenLoop cx={50} cy={93} rx={45} ry={13.5} order={1} />
      </g>
      <g filter="url(#paper-shadow)" transform="translate(190 22) rotate(4 76 92)">
        <rect className="p-sheet" width="152" height="184" rx="6" />
        <rect className="p-photo" x="100" y="18" width="36" height="46" rx="1" />
        <circle className="p-figure" cx="118" cy="35" r="7.5" />
        <path className="p-figure" d="M103 64c1-10 6.5-15 15-15s14 5 15 15z" />
        <rect className="p-bar tape-amount" x="16" y="24" width="60" height="7" rx="1" />
        <rect className="p-bar" x="16" y="44" width="70" height="4" rx="1" />
        <rect className="p-bar" x="16" y="54" width="58" height="4" rx="1" />
        <DateField value="01 Aug 2002" />
        <rect className="d-mrz-band" y="140" width="152" height="44" />
        <path className="o-tick" d="M16 156h120M16 168h120" />
        <PenLoop cx={50} cy={93} rx={45} ry={13.5} order={2} />
      </g>
      <text x="112" y="246" className="d-hand on-desk">
        these two differ
      </text>
    </HeadArt>
  );
}

const BUBBLE =
  'M8 0h140a8 8 0 0 1 8 8v36a8 8 0 0 1-8 8H32L15 66l4-14H8a8 8 0 0 1-8-8V8a8 8 0 0 1 8-8z';

/** The inbox: messages to the office number, in front of the whole team. */
export function InboxArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(26 22) rotate(-3)">
        <path className="p-sheet" d={BUBBLE} />
        <rect className="p-bar" x="16" y="15" width="112" height="5" rx="1" />
        <rect className="p-bar" x="16" y="29" width="78" height="5" rx="1" />
      </g>
      <g filter="url(#paper-shadow)" transform="translate(326 92) rotate(2) scale(-1 1)">
        <path className="p-tint" d={BUBBLE} />
        <rect className="p-bar o-bar-tint" x="28" y="15" width="112" height="5" rx="1" />
        <rect className="p-bar o-bar-tint" x="58" y="29" width="82" height="5" rx="1" />
      </g>
      <g filter="url(#paper-shadow)" transform="translate(40 166) rotate(-2)">
        <path className="p-sheet" d={BUBBLE} />
        <rect className="p-bar" x="16" y="15" width="96" height="5" rx="1" />
        <rect className="p-bar" x="16" y="29" width="120" height="5" rx="1" />
        <g transform="translate(118 -14) rotate(5)">
          <path className="n-paper" d="M0 0h96v26l-7 7H0z" />
          <text className="d-hand d-hand-note art-hand-tag" x="9" y="22">
            I&rsquo;ve got this
          </text>
        </g>
      </g>
      <text x="206" y="50" className="d-hand on-desk">
        the whole team
      </text>
      <text x="206" y="73" className="d-hand on-desk">
        sees it
      </text>
    </HeadArt>
  );
}

const PORTAL_ROWS = [
  { width: 58, done: true },
  { width: 44, done: true },
  { width: 52, done: false },
  { width: 38, done: true },
];

/** The student portal: on the student's own phone, what is done and what is missing. */
export function PhoneArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(150 12) rotate(7 62 116)">
        <rect className="o-darker" width="124" height="232" rx="20" />
        <rect className="p-sheet" x="6" y="6" width="112" height="220" rx="15" />
        <rect className="o-darker" x="46" y="12" width="32" height="8" rx="4" />
        <text className="d-label" x="18" y="44">
          Your file
        </text>
        <rect className="p-bar" x="18" y="52" width="88" height="6" rx="3" />
        <rect className="o-pen" x="18" y="52" width="62" height="6" rx="3" />
        {PORTAL_ROWS.map((row, index) => (
          <g key={row.width} transform={`translate(18 ${84 + index * 27})`}>
            {row.done ? (
              <path className="pen" transform="translate(0 -3) scale(0.7)" d={HAND_TICK} />
            ) : (
              <rect className="pen ghost o-ghost-box" x="0" y="-9" width="11" height="11" rx="2" />
            )}
            <rect
              className={row.done ? 'p-bar' : 'p-bar tape-amount'}
              x="22"
              y="-5"
              width={row.width}
              height="5"
              rx="1"
            />
            <path className="p-rule" d="M0 11h88" />
          </g>
        ))}
        <rect className="o-pen" x="18" y="188" width="88" height="24" rx="6" />
        <text className="d-label art-on-pen" x="62" y="203" textAnchor="middle">
          Upload
        </text>
      </g>
      <text x="14" y="112" className="d-hand on-desk">
        what is done,
      </text>
      <text x="14" y="135" className="d-hand on-desk">
        what is missing
      </text>
      <path className="pen on-desk" d="M118 146c10 6 20 9 32 9" />
      <path className="pen on-desk" d="M140 148c3.5 2.5 7 4.5 10.5 7-3.5 2.5-6.5 5.5-9 9" />
    </HeadArt>
  );
}

const SCRIBBLE_WAVES = [7, 6, 5];

/** A line of handwriting too small to read: `waves` humps, each 15 wide. */
function scribble(waves: number): string {
  return `M0 0c6-5 9 5 15 0${'s9 5 15 0'.repeat(waves - 1)}`;
}

/** The Genuine Student self-review: the student's own answer, counted by hand. */
export function WordCountArt() {
  return (
    <svg className="tool-art" viewBox="0 0 260 170" aria-hidden="true">
      <g filter="url(#paper-shadow)" transform="translate(34 12) rotate(-3)">
        <rect className="p-under" x="3" y="4" width="146" height="150" rx="3" />
        <rect className="p-sheet" width="146" height="150" rx="3" />
        <path className="o-margin" d="M24 0v150" />
        <text x="34" y="26" className="d-label">
          Your answer
        </text>
        {SCRIBBLE_WAVES.map((waves, index) => (
          <g key={waves} transform={`translate(34 ${47 + index * 21})`}>
            <path className="o-scribble" d={scribble(waves)} />
            <path className="p-rule" d="M0 9h102" />
          </g>
        ))}
        <text x="34" y="130" className="d-label">
          Count
        </text>
        <path
          className="pen"
          d="M92 134v-15M98 135v-15M104 134v-15M110 135v-15M88 132c8-3 17-7 26-12"
        />
        <path className="pen" d="M121 134v-15M127 135v-15" />
      </g>
      <text x="192" y="76" className="d-hand on-desk">
        your
      </text>
      <text x="192" y="98" className="d-hand on-desk">
        own
      </text>
      <text x="192" y="120" className="d-hand on-desk">
        words
      </text>
    </svg>
  );
}

/** The consultancy checklist: the licence on the wall, with its number. */
export function LicenceArt() {
  return (
    <svg className="tool-art" viewBox="0 0 260 170" aria-hidden="true">
      <g filter="url(#paper-shadow)" transform="translate(22 14) rotate(-2)">
        <rect className="o-dark" width="148" height="140" rx="3" />
        <rect className="p-warm" x="9" y="9" width="130" height="122" rx="1" />
        <rect className="p-frame p-frame-inner" x="15" y="15" width="118" height="110" />
        <rect className="p-bar tape-amount" x="42" y="28" width="64" height="6" rx="1" />
        <rect className="p-bar" x="30" y="44" width="88" height="4" rx="1" />
        <rect className="p-bar" x="38" y="53" width="72" height="4" rx="1" />
        <text x="26" y="78" className="d-label">
          Licence no.
        </text>
        <path className="pen-highlight" d="M26 90h58" />
        <rect className="p-bar tape-amount" x="26" y="86" width="56" height="6" rx="1" />
        <circle className="d-seal" cx="108" cy="98" r="14" />
        <circle className="d-seal" cx="108" cy="98" r="9.5" />
      </g>
      <text x="184" y="60" className="d-hand on-desk">
        ask to
      </text>
      <text x="184" y="82" className="d-hand on-desk">
        see it
      </text>
      <path className="pen on-desk" d="M200 92c-4 10-12 15-24 16" />
      <path className="pen on-desk" d="M187 99c-3.5 3-7 6-11 8.5 3.5 2 7.5 3 11.5 3" />
    </svg>
  );
}

/** The demo request: sealed, and on its way. */
export function SentArt() {
  return (
    <HeadArt>
      <g filter="url(#paper-shadow)" transform="translate(28 88) rotate(-5) scale(0.92)">
        <rect className="p-warm" width="196" height="128" rx="3" />
        <path className="o-fold" d="M0 128 72 66M196 128 124 66" />
        <path
          className="p-sheet o-flap"
          d="M0 3c0-2 1-3 3-3h190c2 0 3 1 3 3L104 76c-4 3-8 3-12 0z"
        />
        <path className="pen" transform="translate(88 96) scale(1.2)" d={HAND_TICK} />
      </g>
      <path className="pen pen-dashed on-desk" d="M220 76c12-10 30-17 54-21" />
      <g className="pen on-desk" transform="translate(272 12) scale(1.25)">
        {PLANE_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <text x="168" y="224" className="d-hand on-desk">
        sent by email.
      </text>
      <text x="168" y="247" className="d-hand on-desk">
        no copy kept here
      </text>
    </HeadArt>
  );
}

type Drawing = () => ReactNode;

/** The drawing for each free tool, by its slug. */
export const TOOL_ART: Record<string, Drawing> = {
  'compliance-self-check': SelfCheckArt,
  'australia-funds-calculator': CalculatorArt,
  'commission-leak-estimator': TapeArt,
  'gs-answer-self-review': WordCountArt,
  'consultancy-checklist': LicenceArt,
};

/** The drawing for each product module, by its slug. */
export const PRODUCT_ART: Record<string, Drawing> = {
  'document-checks': CompareArt,
  compliance: BinderArt,
  inbox: InboxArt,
  'student-portal': PhoneArt,
  commissions: TapeArt,
};
