import { PenLoop } from './pen';

/**
 * The drawings beside the three jobs on the home page. All of them show invented data, and the
 * caption under each says so.
 */

const CHECKLIST = [
  { label: 'Passport', inFile: true },
  { label: 'Academic transcripts', inFile: true },
  { label: 'English test result', inFile: true },
  { label: 'Offer letter', inFile: true },
  { label: 'Bank statement', inFile: true },
  { label: 'Balance certificate', inFile: true },
  { label: 'Land deed, English translation', inFile: false },
  { label: 'Sponsor’s income documents', inFile: true },
];

const CHECKLIST_ROW_HEIGHT = 33;
const CHECKLIST_FIRST_ROW = 80;

/** A clipboard with one student's checklist: seven items ticked by hand, one circled. */
export function ClipboardArt() {
  return (
    <figure className="art">
      <svg className="art-svg art-clipboard" viewBox="0 0 560 480" aria-hidden="true">
        <defs>
          <linearGradient id="clip-metal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="metal-stop-light" />
            <stop offset="0.55" className="metal-stop-mid" />
            <stop offset="1" className="metal-stop-dark" />
          </linearGradient>
        </defs>
        <g filter="url(#paper-shadow)" transform="translate(84 34) rotate(-3 160 214)">
          <rect className="cb-edge" y="5" width="320" height="428" rx="15" />
          <rect className="cb-board" width="320" height="428" rx="15" />
          <g transform="translate(22 50) rotate(0.9)">
            <rect className="p-sheet p-under" x="3" y="4" width="276" height="356" rx="2" />
            <rect className="p-sheet" width="276" height="356" rx="2" />
            <text x="22" y="36" className="d-title cb-title">
              Checklist
            </text>
            <text x="254" y="36" textAnchor="end" className="d-mono d-ref">
              ST-0142
            </text>
            <path className="p-rule p-rule-strong" d="M22 48h232" />
            {CHECKLIST.map((item, index) => (
              <g
                key={item.label}
                transform={`translate(0 ${CHECKLIST_FIRST_ROW + index * CHECKLIST_ROW_HEIGHT})`}
              >
                <path
                  className="cb-box"
                  d="M22.5-12c4.2-.5 8.4-.4 12.7.1.4 4.3.3 8.5-.2 12.7-4.2.5-8.4.5-12.6 0-.4-4.3-.3-8.5.1-12.8z"
                />
                <text x="47" className={item.inFile ? 'cb-item' : 'cb-item cb-item-missing'}>
                  {item.label}
                </text>
                {item.inFile ? (
                  <path className="pen" d="M23-6c2.6 1.9 4.3 4.2 5.7 7C32-6 37-13 44.5-18" />
                ) : null}
                <path className="p-rule" d="M22 12h232" />
              </g>
            ))}
            <PenLoop cx={134} cy={274} rx={124} ry={15} order={3} />
          </g>
          <rect fill="url(#clip-metal)" x="104" y="-14" width="112" height="46" rx="7" />
          <rect className="cb-clip-lip" x="96" y="22" width="128" height="16" rx="5" />
          <circle className="cb-clip-hole" cx="160" cy="2" r="7" />
        </g>

        {/* The place where the missing page should be. */}
        <g transform="translate(424 196) rotate(7)">
          <rect className="pen on-desk ghost" width="112" height="150" rx="3" />
          <path className="pen on-desk ghost-line" d="M18 34h76M18 52h76M18 70h52" />
          <text x="56" y="104" textAnchor="middle" className="d-hand on-desk">
            not in
          </text>
          <text x="56" y="126" textAnchor="middle" className="d-hand on-desk">
            the file
          </text>
        </g>
        <path className="pen on-desk" d="M412 392c22 8 44-2 56-26" />
        <path className="pen on-desk" d="M455 372c4-2 9-4 14-5 2 4 3 9 3 14" />

        <text x="430" y="92" className="d-hand d-hand-big on-desk">
          7 of 8
        </text>
        <path className="pen on-desk" d="M428 104c22-5 46-4 70-2" />
        <text x="430" y="132" className="d-hand d-hand-small on-desk">
          built from the
        </text>
        <text x="430" y="152" className="d-hand d-hand-small on-desk">
          country rules
        </text>
      </svg>
    </figure>
  );
}

const BOX_FILES = ['Agreements', 'Receipts', 'Counsellors', 'Grievances', 'Quarterly reports'];

/** Five box files on a shelf, in real depth. Each one slides out when pointed at. */
export function ShelfArt() {
  return (
    <figure className="art">
      <div className="shelf" aria-hidden="true">
        <p className="hand shelf-note">what the office keeps</p>
        <div className="shelf-scene">
          <div className="shelf-row">
            {BOX_FILES.map((label, index) => (
              <div key={label} className={`box-file box-file-${index + 1}`}>
                <span className="box-face box-spine">
                  <span className="box-label">{label}</span>
                  <span className="box-ring" />
                </span>
                <span className="box-face box-side" />
                <span className="box-face box-top" />
              </div>
            ))}
            <span className="shelf-board" />
            <span className="shelf-lip" />
          </div>
        </div>
      </div>
      <figcaption className="fine art-caption">
        Agreements, receipts, counsellor records, grievances and the quarterly report: filed as the
        work is done, not gathered afterwards.
      </figcaption>
    </figure>
  );
}

// Claimed and received add up to the totals at the foot of the page.
const LEDGER_ROWS = [
  { student: 'ST-0142', institution: 'Kestrel Institute', claimed: '2,400', received: '2,400' },
  { student: 'ST-0138', institution: 'Wattle Bay University', claimed: '3,150', received: '2,550' },
  { student: 'ST-0131', institution: 'Banksia College', claimed: '1,800', received: '1,800' },
  { student: 'ST-0127', institution: 'Kestrel Institute', claimed: '', received: '' },
  { student: 'ST-0119', institution: 'Wattle Bay University', claimed: '2,950', received: '' },
];

const LEDGER_ROW_HEIGHT = 36;
const LEDGER_FIRST_ROW = 112;

/** A commission ledger marked up by hand: one payment short, one claim never sent. */
export function LedgerArt() {
  return (
    <figure className="art">
      <svg className="art-svg art-ledger" viewBox="0 0 560 470" aria-hidden="true">
        <g filter="url(#paper-shadow)" transform="translate(238 8) rotate(6)">
          <rect className="p-sheet p-cool" width="290" height="360" rx="2" />
          <text x="24" y="38" className="d-title">
            WATTLE BAY UNIVERSITY
          </text>
          <text x="24" y="50" className="d-label">
            Commission claim form
          </text>
          <rect className="p-bar" x="24" y="66" width="200" height="5" rx="1" />
          <rect className="p-bar" x="24" y="79" width="236" height="5" rx="1" />
        </g>
        <g filter="url(#paper-shadow)" transform="translate(22 98) rotate(-2.5)">
          <rect className="p-sheet p-under" x="3" y="4" width="474" height="352" rx="2" />
          <rect className="p-sheet" width="474" height="352" rx="2" />
          <text x="24" y="40" className="d-title cb-title">
            Commission
          </text>
          <text x="380" y="40" textAnchor="end" className="d-label">
            Amounts in AUD
          </text>
          <rect className="p-tint" x="16" y="62" width="372" height="20" />
          <text x="24" y="75" className="d-label">
            Student
          </text>
          <text x="96" y="75" className="d-label">
            Institution
          </text>
          <text x="300" y="75" textAnchor="end" className="d-label">
            Claimed
          </text>
          <text x="380" y="75" textAnchor="end" className="d-label">
            Received
          </text>
          {LEDGER_ROWS.map((row, index) => (
            <g
              key={row.student}
              transform={`translate(0 ${LEDGER_FIRST_ROW + index * LEDGER_ROW_HEIGHT})`}
            >
              <text x="24" className="lg-cell d-mono">
                {row.student}
              </text>
              <text x="96" className="lg-cell">
                {row.institution}
              </text>
              <text x="300" textAnchor="end" className="lg-cell d-mono">
                {row.claimed}
              </text>
              <text x="380" textAnchor="end" className="lg-cell d-mono">
                {row.received}
              </text>
              <path className="p-rule" d="M16 13h372" />
            </g>
          ))}
          <path className="p-rule p-rule-strong" d="M16 276h372" />
          <text x="96" y="298" className="lg-cell d-strong">
            Total
          </text>
          <text x="300" y="298" textAnchor="end" className="lg-cell d-mono d-strong">
            10,300
          </text>
          <text x="380" y="298" textAnchor="end" className="lg-cell d-mono d-strong">
            6,750
          </text>
          <text x="96" y="326" className="lg-cell d-strong">
            Still owed
          </text>
          <path className="pen-highlight lg-highlight" d="M330 322h54" />
          <text x="380" y="327" textAnchor="end" className="d-key d-mono">
            3,550
          </text>

          {/* Paid in full: a tick. Paid short: circled. Never claimed, or not paid: a note. */}
          <path className="pen" d="M396 106c2.6 1.9 4.3 4.2 5.7 7 3.3-7 8.3-14 15.8-19" />
          <path className="pen" d="M396 178c2.6 1.9 4.3 4.2 5.7 7 3.3-7 8.3-14 15.8-19" />
          <path className="pen-highlight lg-highlight" d="M346 144h38" />
          <PenLoop cx={364} cy={144} rx={29} ry={13} order={3} />
          <text x="400" y="150" className="d-hand d-hand-small">
            600 short
          </text>
          <text x="232" y="224" className="d-hand d-hand-small">
            enrolled, no claim sent
          </text>
          <text x="322" y="260" className="d-hand d-hand-small">
            not paid yet
          </text>
        </g>
      </svg>
    </figure>
  );
}
