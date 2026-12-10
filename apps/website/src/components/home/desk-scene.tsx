import { PenLoop, PenNumber } from './pen';
import { Tilt } from './tilt';

/**
 * The hero illustration: one student's file laid out on a desk and marked up by hand.
 * Every layer is its own drawing at its own height above the desk, so the pile has real depth
 * when the desk leans. All names, numbers and documents are invented and say so.
 */

const VIEW_BOX = '0 0 800 720';

const MRZ_LINE_LENGTH = 44;
const MRZ_FILLER = '<';
const MRZ_NAME_LINE = 'P<NPLSHRESTHA<<AASHA'.padEnd(MRZ_LINE_LENGTH, MRZ_FILLER);
// Document number, nationality, birth date (YYMMDD, matching the page above it), sex, expiry.
const MRZ_DATA_LINE = `${'X0142857<0NPL0208010F3208012'.padEnd(MRZ_LINE_LENGTH - 2, MRZ_FILLER)}00`;

const SUBJECTS = [
  { name: 'English', grade: 'A' },
  { name: 'Nepali', grade: 'B+' },
  { name: 'Mathematics', grade: 'A' },
  { name: 'Physics', grade: 'B+' },
  { name: 'Chemistry', grade: 'B' },
  { name: 'Computer Science', grade: 'A+' },
];

// The balances add up, line by line, to the closing balance that is circled.
const STATEMENT_ROWS = [
  { text: 58, withdrawal: '', deposit: '', balance: '45,10,115.00' },
  { text: 96, withdrawal: '', deposit: '1,50,000.00', balance: '46,60,115.00' },
  { text: 72, withdrawal: '35,000.00', deposit: '', balance: '46,25,115.00' },
  { text: 108, withdrawal: '', deposit: '2,20,000.00', balance: '48,45,115.00' },
  { text: 64, withdrawal: '12,500.00', deposit: '', balance: '48,32,615.00' },
  { text: 86, withdrawal: '40,000.00', deposit: '', balance: '47,92,615.00' },
  { text: 102, withdrawal: '', deposit: '60,000.00', balance: '48,52,615.00' },
  { text: 68, withdrawal: '32,500.00', deposit: '', balance: '48,20,115.00' },
];

// Wavy security lines printed across the passport page.
const GUILLOCHE_ROWS = [34, 52, 70, 88, 106, 124, 142, 160];

const NOTE_LINES = ['date of birth', 'bank balance', 'deed translation'];

function Field({
  x,
  y,
  label,
  value,
  kind = 'd-value',
  gap = 13,
}: {
  x: number;
  y: number;
  label: string;
  value: string;
  kind?: string;
  gap?: number;
}) {
  return (
    <>
      <text x={x} y={y} className="d-label">
        {label}
      </text>
      <text x={x} y={y + gap} className={kind}>
        {value}
      </text>
    </>
  );
}

function Signature({ x, y }: { x: number; y: number }) {
  return (
    <path
      className="d-signature"
      transform={`translate(${x} ${y})`}
      d="M0 12c6-9 11-14 14-11 3 4-8 18-5 19 4 1 9-17 15-16 4 1-3 12 1 12 5 0 7-9 12-9 3 0 1 7 5 7 6 0 12-6 22-8"
    />
  );
}

function Folder() {
  return (
    <svg className="desk-layer desk-layer-folder" viewBox={VIEW_BOX}>
      <g transform="translate(58 52) rotate(-2.5 322 312)">
        <path className="f-tab" d="M26 28 37 7c2-4 5-7 10-7h152c5 0 8 3 10 7l11 21z" />
        <rect className="f-body" y="26" width="644" height="598" rx="9" />
        <path className="f-crease" d="M0 46h644" />
        <rect className="p-sheet" x="46" y="6" width="156" height="17" rx="2" />
        <text x="54" y="18" className="d-mono d-tab">
          ST-0142 · SHRESTHA, A.
        </text>
      </g>
    </svg>
  );
}

function Transcript() {
  return (
    <svg className="desk-layer desk-layer-transcript" viewBox={VIEW_BOX}>
      <g transform="translate(92 96) rotate(-7)">
        <rect className="p-sheet p-warm" width="290" height="390" rx="2" />
        <path className="p-fold" d="M0 196h290" />
        <circle className="p-edge" cx="145" cy="34" r="13" />
        <path className="p-edge" d="M138 38l7-11 7 11zM139 34h12" />
        <text x="145" y="64" textAnchor="middle" className="d-title">
          NILGIRI HILL SECONDARY SCHOOL
        </text>
        <text x="145" y="76" textAnchor="middle" className="d-label">
          Academic transcript
        </text>
        <path className="p-rule p-rule-strong" d="M22 88h246" />
        <Field x={22} y={104} label="Name of student" value="SHRESTHA, Aasha" />
        <Field x={22} y={131} label="Date of birth" value="11 Aug 2002" kind="d-key" gap={18} />
        <Field x={160} y={134} label="Symbol no." value="0142857 A" kind="d-value d-mono" />
        <path className="pen-highlight" d="M20 145h76" />
        <PenLoop cx={59} cy={145} rx={50} ry={11.5} order={1} />
        <PenNumber x={127} y={138} n={1} order={1} />

        <rect className="p-tint" x="22" y="164" width="246" height="16" />
        <text x="28" y="175" className="d-label">
          Subject
        </text>
        <text x="206" y="175" textAnchor="end" className="d-label">
          Credit
        </text>
        <text x="262" y="175" textAnchor="end" className="d-label">
          Grade
        </text>
        {SUBJECTS.map((subject, index) => (
          <g key={subject.name} transform={`translate(0 ${196 + index * 19})`}>
            <text x="28" className="d-small">
              {subject.name}
            </text>
            <text x="206" textAnchor="end" className="d-small d-mono">
              5
            </text>
            <text x="262" textAnchor="end" className="d-small d-strong">
              {subject.grade}
            </text>
            <path className="p-rule" d="M22 6h246" />
          </g>
        ))}
        <circle className="d-seal" cx="62" cy="340" r="24" />
        <circle className="d-seal" cx="62" cy="340" r="18" />
        <Signature x={184} y={326} />
        <path className="p-rule" d="M176 352h88" />
        <text x="220" y="363" textAnchor="middle" className="d-label">
          Principal
        </text>

        {/* A passport-size photo, clipped to the corner the way files arrive. */}
        <g transform="translate(206 -20) rotate(6)">
          <rect className="p-sheet p-photo-edge" width="46" height="58" rx="1.5" />
          <rect className="p-photo" x="3" y="3" width="40" height="52" />
          <circle className="p-figure" cx="23" cy="24" r="9" />
          <path className="p-figure" d="M7 55c1-12 8-18 16-18s15 6 16 18z" />
          <path className="d-clip" d="M14-9v34c0 5 8 5 8 0V-4c0-7-12-7-12 0v31c0 9 16 9 16 0V-2" />
        </g>
      </g>
    </svg>
  );
}

function Statement() {
  return (
    <svg className="desk-layer desk-layer-statement" viewBox={VIEW_BOX}>
      <g transform="translate(378 36) rotate(4.5)">
        <rect className="p-sheet" width="330" height="420" rx="2" />
        <path className="p-fold" d="M0 142h330M0 282h330" />
        <rect className="d-logo" x="22" y="18" width="18" height="18" rx="4" />
        <path className="d-logo-mark" d="M26 31l5-8 5 8" />
        <text x="48" y="28" className="d-title">
          MAKALU TRUST BANK LIMITED
        </text>
        <text x="48" y="39" className="d-label">
          Statement of account
        </text>
        <text x="308" y="28" textAnchor="end" className="d-label">
          Page 1 of 1
        </text>
        <path className="p-rule p-rule-strong" d="M22 50h286" />
        <Field x={22} y={66} label="Account holder" value="SHRESTHA, Ramesh" />
        <Field x={160} y={66} label="Account no." value="014-2085-7390-01" kind="d-value d-mono" />
        <Field x={262} y={66} label="Currency" value="NPR" />

        <rect className="p-tint" x="22" y="94" width="286" height="16" />
        <text x="28" y="105" className="d-label">
          Date
        </text>
        <text x="62" y="105" className="d-label">
          Particulars
        </text>
        <text x="196" y="105" textAnchor="end" className="d-label">
          Withdrawal
        </text>
        <text x="250" y="105" textAnchor="end" className="d-label">
          Deposit
        </text>
        <text x="304" y="105" textAnchor="end" className="d-label">
          Balance
        </text>
        {STATEMENT_ROWS.map((row, index) => (
          <g key={row.balance} transform={`translate(0 ${126 + index * 17})`}>
            <rect className="p-bar" x="28" y="-6" width="24" height="5" rx="1" />
            <rect className="p-bar" x="62" y="-6" width={row.text} height="5" rx="1" />
            <text x="196" textAnchor="end" className="d-tiny d-mono">
              {row.withdrawal}
            </text>
            <text x="250" textAnchor="end" className="d-tiny d-mono">
              {row.deposit}
            </text>
            <text x="304" textAnchor="end" className="d-tiny d-mono">
              {row.balance}
            </text>
            <path className="p-rule" d="M22 6h286" />
          </g>
        ))}

        <path className="p-rule p-rule-strong" d="M22 262h286" />
        <text x="28" y="282" className="d-label">
          Closing balance
        </text>
        <path className="pen-highlight" d="M186 279h122" />
        <text x="304" y="283" textAnchor="end" className="d-key d-mono">
          NPR 48,20,115.00
        </text>
        <PenLoop cx={246} cy={279} rx={70} ry={12.5} order={2} />
        <PenNumber x={160} y={277} n={2} order={2} />

        <rect className="p-bar" x="22" y="310" width="180" height="4" rx="1" />
        <rect className="p-bar" x="22" y="320" width="236" height="4" rx="1" />
        <rect className="p-bar" x="22" y="330" width="150" height="4" rx="1" />
      </g>
    </svg>
  );
}

function Certificate() {
  return (
    <svg className="desk-layer desk-layer-certificate" viewBox={VIEW_BOX}>
      <g transform="translate(486 402) rotate(-3.5)">
        <rect className="p-sheet p-cool" width="262" height="158" rx="2" />
        <rect className="p-frame" x="8" y="8" width="246" height="142" rx="1" />
        <rect className="p-frame p-frame-inner" x="11.5" y="11.5" width="239" height="135" />
        <text x="131" y="34" textAnchor="middle" className="d-title">
          MAKALU TRUST BANK LIMITED
        </text>
        <text x="131" y="46" textAnchor="middle" className="d-label">
          Balance certificate
        </text>
        <rect className="p-bar" x="52" y="58" width="158" height="4" rx="1" />
        <rect className="p-bar" x="72" y="67" width="118" height="4" rx="1" />
        <text x="131" y="84" textAnchor="middle" className="d-label">
          Balance in account 014-2085-7390-01
        </text>
        <path className="pen-highlight" d="M70 102h122" />
        <text x="131" y="106.5" textAnchor="middle" className="d-key d-mono">
          NPR 48,02,115.00
        </text>
        <PenLoop cx={131} cy={102} rx={72} ry={12.5} order={2} />
        <PenNumber x={224} y={88} n={2} order={2} />
        <Signature x={170} y={116} />
        <text x="204" y="143" textAnchor="middle" className="d-label">
          Authorised signatory
        </text>
      </g>
    </svg>
  );
}

function Passport() {
  return (
    <svg className="desk-layer desk-layer-passport" viewBox={VIEW_BOX}>
      <defs>
        <clipPath id="passport-page">
          <rect width="350" height="236" rx="6" />
        </clipPath>
      </defs>
      <g transform="translate(196 440) rotate(3.5)">
        <rect className="d-cover" x="2" y="4" width="352" height="238" rx="8" />
        <rect className="p-sheet p-under" x="1" y="2" width="351" height="237" rx="7" />
        <rect className="p-sheet p-cool" width="350" height="236" rx="6" />
        <g clipPath="url(#passport-page)">
          {GUILLOCHE_ROWS.map((y) => (
            <path
              key={y}
              className="d-guilloche"
              transform={`translate(0 ${y})`}
              d="M-10 0c30-16 60 16 90 0s60-16 90 0 60 16 90 0 60-16 90 0 60 16 90 0"
            />
          ))}
          <rect className="d-gutter" width="350" height="12" />
        </g>
        <text x="18" y="30" className="d-title">
          PASSPORT
        </text>

        <rect className="p-photo" x="18" y="42" width="84" height="106" rx="3" />
        <circle className="p-figure" cx="60" cy="82" r="17" />
        <path className="p-figure" d="M26 148c2-24 16-36 34-36s32 12 34 36z" />

        <Field x={118} y={52} label="Type" value="P" />
        <Field x={156} y={52} label="Code" value="NPL" />
        <Field x={212} y={52} label="Passport no." value="X0142857" kind="d-value d-mono" />
        <Field x={118} y={80} label="Surname" value="SHRESTHA" />
        <Field x={212} y={80} label="Given names" value="AASHA" />
        <Field x={118} y={106} label="Date of birth" value="01 AUG 2002" kind="d-key" gap={17} />
        <Field x={252} y={108} label="Sex" value="F" />
        <Field x={290} y={108} label="Place" value="KTM" />
        <path className="pen-highlight" d="M116 119h84" />
        <PenLoop cx={158} cy={119} rx={54} ry={11.5} order={1} />
        <PenNumber x={228} y={130} n={1} order={1} />
        <Field x={118} y={142} label="Date of issue" value="02 AUG 2022" />
        <Field x={252} y={142} label="Date of expiry" value="01 AUG 2032" />

        <rect
          className="d-mrz-band"
          y="172"
          width="350"
          height="64"
          clipPath="url(#passport-page)"
        />
        <text x="18" y="197" className="d-mrz">
          {MRZ_NAME_LINE}
        </text>
        <text x="18" y="216" className="d-mrz">
          {MRZ_DATA_LINE}
        </text>
      </g>
    </svg>
  );
}

function StickyNote() {
  return (
    <svg className="desk-layer desk-layer-note" viewBox={VIEW_BOX}>
      <g transform="translate(20 506) rotate(-5)">
        <path className="n-paper" d="M0 0h186v152l-26 28H0z" />
        <path className="n-glue" d="M0 0h186v26H0z" />
        <path className="n-curl" d="M186 152l-26 28c2-10 1-18-3-25 9 3 19 2 29-3z" />
        <text x="16" y="50" className="d-hand d-hand-note">
          before this file
        </text>
        <text x="16" y="73" className="d-hand d-hand-note">
          leaves the office:
        </text>
        {NOTE_LINES.map((line, index) => (
          <g key={line} transform={`translate(0 ${100 + index * 25})`}>
            <path
              className="pen pen-note"
              d="M17-13c5-4 13-3 15 3 2 7-4 12-10 11-7-1-9-9-5-14 2-2 5-3 8-3"
            />
            <text x="23" y="2.5" textAnchor="middle" className="d-hand d-hand-number d-hand-note">
              {index + 1}
            </text>
            <text x="40" y="3" className="d-hand d-hand-list d-hand-note">
              {line}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

function PenShadow() {
  return (
    <svg className="desk-layer desk-layer-pen-shadow" viewBox={VIEW_BOX}>
      <g transform="translate(556 690) rotate(-17)">
        <rect
          className="cast-shadow"
          filter="url(#soft-blur)"
          x="4"
          y="-4"
          width="252"
          height="13"
          rx="6"
        />
      </g>
    </svg>
  );
}

function DeskPen() {
  return (
    <svg className="desk-layer desk-layer-pen" viewBox={VIEW_BOX}>
      <defs>
        <linearGradient id="pen-barrel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="pen-stop-light" />
          <stop offset="0.34" className="pen-stop-body" />
          <stop offset="1" className="pen-stop-dark" />
        </linearGradient>
        <linearGradient id="pen-metal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="metal-stop-light" />
          <stop offset="0.5" className="metal-stop-mid" />
          <stop offset="1" className="metal-stop-dark" />
        </linearGradient>
      </defs>
      <g transform="translate(556 676) rotate(-17)">
        <path className="pen-nib" d="M0 0l9-2.2v4.4z" />
        <path fill="url(#pen-metal)" d="M8-2.4 30-6.5v13L8 2.4z" />
        <rect className="pen-grip" x="30" y="-7" width="46" height="14" rx="2" />
        <path className="pen-grip-line" d="M38-7v14M44-7v14M50-7v14M56-7v14M62-7v14M68-7v14" />
        <rect fill="url(#pen-barrel)" x="76" y="-7.5" width="150" height="15" rx="3" />
        <rect fill="url(#pen-metal)" x="222" y="-7.5" width="9" height="15" />
        <rect fill="url(#pen-barrel)" x="231" y="-5" width="20" height="10" rx="4" />
        <path className="pen-clip" d="M150-11h80c3 0 3 4.5 0 4.5h-74z" />
      </g>
    </svg>
  );
}

/**
 * A cup of tea on its saucer, built from discs stacked up from the desk, so it stands in real
 * depth and moves against the papers when the desk leans.
 */
function TeaCup() {
  return (
    <div className="cup" aria-hidden="true">
      <span className="cup-shadow" />
      <span className="cup-part cup-saucer" />
      <span className="cup-part cup-well" />
      <span className="cup-handle cup-handle-1" />
      <span className="cup-handle cup-handle-2" />
      <span className="cup-handle cup-handle-3" />
      <span className="cup-part cup-wall cup-wall-1" />
      <span className="cup-part cup-wall cup-wall-2" />
      <span className="cup-part cup-wall cup-wall-3" />
      <span className="cup-part cup-wall cup-wall-4" />
      <span className="cup-part cup-wall cup-wall-5" />
      <span className="cup-part cup-tea" />
      <span className="cup-part cup-rim" />
    </div>
  );
}

/** The hero figure. The drawing is decorative; the caption carries its meaning in words. */
export function DeskScene() {
  return (
    <figure className="desk">
      <Tilt className="desk-stage">
        <div className="desk-plane" aria-hidden="true">
          <Folder />
          <Transcript />
          <Statement />
          <Certificate />
          <Passport />
          <StickyNote />
          <PenShadow />
          <DeskPen />
          <TeaCup />
        </div>
      </Tilt>
      <figcaption className="desk-caption fine">
        <span className="visually-hidden">
          One student’s file on a desk, marked up by hand. Three things are numbered: the date of
          birth differs between the transcript and the passport, the balance differs between the
          bank statement and the balance certificate, and the English translation of a land deed is
          not in the file.{' '}
        </span>
      </figcaption>
    </figure>
  );
}
