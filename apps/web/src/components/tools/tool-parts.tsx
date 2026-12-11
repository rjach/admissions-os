import type { ToolFee, ToolPack, ToolSource } from '@aos/shared';
import { buttonVariants, formatIsoDate, Section } from '@aos/ui';
import { ExternalLink, TriangleAlert } from 'lucide-react';
import { RecordList, RecordRow } from '@/components/record-list';
import { formatMoney } from '@/lib/money';
import type { OfficialLink } from '@/lib/official-links';

/** The site a source link leads to, such as "example.org". */
function siteName(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

/** Opens another site in a new tab, without giving it a handle on this one. */
export function OpenSiteButton({ link, label }: { link: OfficialLink; label: string }) {
  return (
    <a href={link.url} target="_blank" rel="noopener noreferrer" className={buttonVariants({})}>
      {label}
      <ExternalLink aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** How far to trust what is on the screen: draft, reviewed, or past its review date. */
export function PackNotice({ pack }: { pack: ToolPack }) {
  const review = formatIsoDate(pack.nextReview);
  const warning = pack.reviewOverdue
    ? `Our ${pack.name} information was due for review on ${review}. Do not treat it as current.`
    : pack.status === 'draft'
      ? `Our ${pack.name} information is a draft that has not been reviewed. Review is due by ${review}. Check the official site before you tell a student.`
      : null;
  if (!warning) {
    return <p className="text-muted-foreground text-[13px]">{`Next review: ${review}.`}</p>;
  }
  return (
    <p role="note" className="bg-warning/12 flex gap-2.5 rounded-lg px-4 py-3 text-[13px]">
      <TriangleAlert aria-hidden="true" className="text-warning mt-0.5 size-4 shrink-0" />
      <span className="leading-relaxed">{warning}</span>
    </p>
  );
}

export function FeeSection({ title, fee }: { title: string; fee: ToolFee }) {
  return (
    <Section title={title}>
      <div className="grid gap-2 p-5">
        {fee ? (
          <>
            <p className="tabular text-2xl font-semibold tracking-[-0.02em]">
              {formatMoney(fee.amountMinor, fee.currency)}
            </p>
            <p className="text-muted-foreground text-[13px]">
              {fee.effectiveFrom ? `From ${formatIsoDate(fee.effectiveFrom)}. ` : ''}
              {`Read on ${formatIsoDate(fee.retrievedOn)}.`}
            </p>
            <p className="text-muted-foreground border-t pt-3 text-[13px] leading-relaxed">
              Check the official site for the fee that applies to this person.
            </p>
          </>
        ) : (
          <p className="text-sm">We do not have a fee we can show. Check the official site.</p>
        )}
      </div>
    </Section>
  );
}

export function SourcesSection({ sources }: { sources: ToolSource[] }) {
  return (
    <Section title="Sources" card={false}>
      <RecordList label="Sources">
        {sources.map((source) => (
          <RecordRow key={source.id} className="flex-col items-start gap-2">
            <p className="text-[13px] leading-relaxed">
              {source.title}
              {source.type === 'primary' ? null : (
                <span className="text-muted-foreground"> (not an official source)</span>
              )}
            </p>
            <p className="text-muted-foreground text-[12px]">
              Read on {formatIsoDate(source.retrievedOn)}.
            </p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {source.urls.map((url) => (
                <li key={url}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary-ink inline-flex items-center gap-1 text-[13px] break-all underline-offset-2 hover:underline focus-visible:underline"
                  >
                    {siteName(url)}
                    <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </RecordRow>
        ))}
      </RecordList>
    </Section>
  );
}
