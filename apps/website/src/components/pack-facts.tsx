import { formatDate, formatMoney, todayIso } from '@/lib/format';
import {
  isPastReview,
  packManifest,
  type Confidence,
  type PackCode,
  type PackFigure,
  type PackRule,
  type PackSource,
  type PackValue,
} from '@/lib/packs';
import { Chip, Notice } from './ui';

const CONFIDENCE: Record<Confidence, { label: string; meaning: string; tone?: 'ok' | 'warn' }> = {
  H: { label: 'High confidence', meaning: 'read from a primary source', tone: 'ok' },
  M: { label: 'Medium confidence', meaning: 'several secondary sources agree' },
  L: {
    label: 'Low confidence',
    meaning: 'a single secondary source, a conflict, or unconfirmed practice',
    tone: 'warn',
  },
};

export function ConfidenceChip({ confidence }: { confidence: Confidence }) {
  const entry = CONFIDENCE[confidence];
  return (
    <span title={entry.meaning}>
      <Chip tone={entry.tone}>{entry.label}</Chip>
    </span>
  );
}

/** "Check the official site" whenever a fact rests on secondary sources only. */
function needsOfficialCheck(sources: PackSource[]): boolean {
  return !sources.some((source) => source.type === 'primary');
}

export function SourceList({ sources }: { sources: PackSource[] }) {
  return (
    <ul className="sources">
      {sources.map((source) => (
        <li key={source.id}>
          <span>
            <span className="mono fine">{source.id}</span> {source.title_en}
            <span className="fine"> ({source.type})</span>
          </span>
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

function FactMeta({
  confidence,
  retrievedOn,
  sources,
}: {
  confidence: Confidence;
  retrievedOn: string;
  sources: PackSource[];
}) {
  return (
    <div className="stack">
      <div className="actions">
        <ConfidenceChip confidence={confidence} />
        <Chip>Checked on {formatDate(retrievedOn)}</Chip>
      </div>
      {needsOfficialCheck(sources) ? (
        <p className="fine">
          Not from a primary source. Check the official site before relying on it.
        </p>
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

/** A figure with its value (or each conflicting candidate), confidence and sources. */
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
      <FactMeta
        confidence={figure.confidence}
        retrievedOn={figure.retrieved_on}
        sources={figure.sources}
      />
    </div>
  );
}

/** A rule as written in the pack, with confidence and sources. */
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
      <FactMeta
        confidence={rule.confidence}
        retrievedOn={rule.retrieved_on}
        sources={rule.sources}
      />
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
          : `${manifest.name_en} rules: ${manifest.status} pack, version ${manifest.version}`
      }
      tone={pastReview ? 'accent' : 'warn'}
    >
      {pastReview ? (
        <p>They may be out of date. Check the official site before relying on any figure here.</p>
      ) : (
        <p>
          {manifest.status === 'draft'
            ? 'Not yet reviewed by a practitioner. '
            : `Reviewed on ${manifest.reviewed_on ? formatDate(manifest.reviewed_on) : 'an unrecorded date'}. `}
          Next review by {formatDate(manifest.next_review)}. Each figure shows where it comes from
          and how sure we are.
        </p>
      )}
    </Notice>
  );
}
