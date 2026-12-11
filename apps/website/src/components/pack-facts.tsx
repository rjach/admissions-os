import { formatDate, formatMoney, todayIso } from '@/lib/format';
import {
  isPastReview,
  packManifest,
  type PackCode,
  type PackFigure,
  type PackRule,
  type PackSource,
  type PackValue,
} from '@/lib/packs';
import { Chip, Notice } from './ui';

/** "Check the official site" whenever a fact rests on secondary sources only. */
function needsOfficialCheck(sources: PackSource[]): boolean {
  return !sources.some((source) => source.type === 'primary');
}

export function SourceList({ sources }: { sources: PackSource[] }) {
  return (
    <ul className="sources">
      {sources.map((source) => (
        <li key={source.id}>
          <span>{source.title_en}</span>
          {source.urls.map((url) => (
            <a key={url} href={url} rel="noopener noreferrer" className="fine">
              {new URL(url).hostname}
            </a>
          ))}
          {source.access_note_en ? <span className="fine">{source.access_note_en}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function FactMeta({ retrievedOn, sources }: { retrievedOn: string; sources: PackSource[] }) {
  return (
    <div className="stack">
      <div className="actions">
        <Chip>Checked on {formatDate(retrievedOn)}</Chip>
      </div>
      {needsOfficialCheck(sources) ? (
        <p className="fine">Check the official site before relying on this.</p>
      ) : null}
      <details>
        <summary className="fine">Sources ({sources.length})</summary>
        <div className="stack small">
          <SourceList sources={sources} />
        </div>
      </details>
    </div>
  );
}

const BASIS_POINTS_PER_PERCENT = 100;

const UNIT_LABEL: Record<string, string> = { months: 'months', years: 'years', words: 'words' };

/** @returns a value as a reader would say it */
export function formatPackValue(value: PackValue): string {
  switch (value.kind) {
    case 'money':
      return formatMoney(value.amount_minor, value.currency);
    case 'count':
      return `${String(value.count)} ${UNIT_LABEL[value.unit] ?? value.unit}`;
    case 'date':
      return formatDate(value.date);
    case 'rate':
      // Basis points: 1300 is 13 %.
      return `${String(value.basis_points / BASIS_POINTS_PER_PERCENT)} %`;
  }
}

/** A figure with its value (or each conflicting candidate), the date it was checked and its sources. */
export function FigureFact({ figure, per }: { figure: PackFigure; per?: string }) {
  const perText = per ?? (figure.per ? ` per ${figure.per}` : '');
  return (
    <div className="figure-row">
      <div className="stack">
        <p className="subheading">{figure.label_en}</p>
        {figure.value ? (
          <p className="figure-value">
            {formatPackValue(figure.value)}
            <span className="small muted">{perText}</span>
          </p>
        ) : (
          <div className="stack">
            <p className="figure-value">Sources disagree</p>
            <p className="small muted">
              Reported values:{' '}
              {(figure.candidates ?? [])
                .map((candidate) => formatPackValue(candidate))
                .join(' or ')}
              .
            </p>
          </div>
        )}
        {figure.effective_from ? (
          <p className="fine">From {formatDate(figure.effective_from)}</p>
        ) : null}
      </div>
      <FactMeta retrievedOn={figure.retrieved_on} sources={figure.sources} />
    </div>
  );
}

/** A rule as written in the pack, with the date it was checked and its sources. */
export function RuleFact({ rule, children }: { rule: PackRule; children?: React.ReactNode }) {
  return (
    <div className="figure-row">
      <div className="stack">
        <p>{rule.rule_en}</p>
        {rule.effective_from ? (
          <p className="fine">From {formatDate(rule.effective_from)}</p>
        ) : null}
        {rule.cycle_en ? <p className="fine">How often: {rule.cycle_en}</p> : null}
        {children}
      </div>
      <FactMeta retrievedOn={rule.retrieved_on} sources={rule.sources} />
    </div>
  );
}

/**
 * The pack's status line. A pack past its review date is never presented as current.
 */
export function PackStatus({ pack }: { pack: PackCode }) {
  const manifest = packManifest(pack);
  const pastReview = isPastReview(manifest, todayIso());
  return (
    <Notice
      title={
        pastReview
          ? `These figures are past their review date (${formatDate(manifest.next_review)})`
          : `Where these ${manifest.name_en} figures come from`
      }
      tone={pastReview ? 'accent' : 'warn'}
    >
      {pastReview ? (
        <p>They may be out of date. Check the official site before relying on any figure here.</p>
      ) : (
        <p>
          {manifest.status === 'draft'
            ? 'Read from official sources. A practising consultant has not checked them yet. '
            : `Checked on ${manifest.reviewed_on ? formatDate(manifest.reviewed_on) : 'an unrecorded date'}. `}
          We check them again by {formatDate(manifest.next_review)}. Each figure shows its source.
        </p>
      )}
    </Notice>
  );
}
