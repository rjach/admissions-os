/**
 * The hero illustration: a student file with three findings, as the review screen will show
 * them. Synthetic data, from marketing/06-landing-page.md. Labelled as an illustration.
 */
const FINDINGS = [
  {
    title: 'Date of birth differs',
    detail: 'Citizenship: 2059-04-12 BS (28 Jul 2002). Passport: 1 Aug 2002.',
  },
  {
    title: 'Funds below the worksheet total',
    detail: 'Evidence on file is AUD 7,210 short of the total the worksheet requires.',
  },
  {
    title: 'Translation missing',
    detail: 'The mortgage deed has no linked English translation.',
  },
];

export function ReviewSlip() {
  return (
    <figure className="reveal reveal-3">
      <div className="slip">
        <div className="slip-head">
          <span>File SYN-0142 · Nepal to Australia</span>
          <span aria-hidden="true">3 findings</span>
        </div>
        <ol className="slip-body" aria-label="Findings">
          {FINDINGS.map((finding, index) => (
            <li key={finding.title} className="finding">
              <span className="finding-number" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="finding-title">{finding.title}</span>
              <span className="finding-detail tabular">{finding.detail}</span>
              <span className="finding-actions" aria-hidden="true">
                <span>Resolve with note</span>
                <span>Ask for a new document</span>
              </span>
            </li>
          ))}
        </ol>
        <span className="stamp" aria-hidden="true">
          For human review
        </span>
      </div>
      <figcaption className="slip-caption fine">
        Illustration with a synthetic student file. Findings help your staff review a file; they do
        not verify that a document is authentic.
      </figcaption>
    </figure>
  );
}
