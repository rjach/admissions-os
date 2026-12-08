import { DescriptionList, formatIsoDate, ListSkeleton, Section, todayIso } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { ErrorState, NoRecordsState } from '@/components/states';
import { depositRequirementQueryOptions } from '@/lib/compliance-api';
import { formatMoney } from '@/lib/money';

/** How sure the pack is of a figure (`country-rules-and-research.md`). */
const CONFIDENCE_LABELS: Record<string, string> = {
  H: 'High: read from a primary source',
  M: 'Medium: several secondary sources agree',
  L: 'Low: a single secondary source, or sources disagree',
};

const PRIMARY_CONFIDENCE = 'H';

/**
 * The deposit the regulator asks per office, from the Nepal country pack,
 * beside the consultancy's own records. It is shown for reference with its
 * sources and review date; nothing here checks a record against it.
 */
export function DepositRequirement() {
  const requirement = useQuery(depositRequirementQueryOptions);
  return (
    <Section
      title="What the regulator asks per office"
      description="From the Nepal country pack, for reference. Your own records are below."
    >
      {requirement.isPending ? (
        <ListSkeleton rows={2} label="Loading the deposit figure" />
      ) : requirement.isError ? (
        <ErrorState error={requirement.error} onRetry={() => void requirement.refetch()} />
      ) : (
        <RequirementBody requirement={requirement.data} />
      )}
    </Section>
  );
}

function RequirementBody({
  requirement,
}: {
  requirement: {
    labelEn: string | null;
    amountMinor: number | null;
    currency: string | null;
    per: string | null;
    sourceIds: string[];
    retrievedOn: string | null;
    confidence: string | null;
    noteEn: string | null;
    packCode: string;
    packVersion: string;
    packNextReview: string;
  };
}) {
  if (requirement.amountMinor === null || requirement.currency === null) {
    return (
      <NoRecordsState
        title="No settled figure in the country pack"
        description="Sources disagree or have not been read yet. Check the official site for the deposit the regulator asks."
      />
    );
  }
  const pastReview = requirement.packNextReview < todayIso();
  const primary = requirement.confidence === PRIMARY_CONFIDENCE;
  const amount = formatMoney(requirement.amountMinor, requirement.currency);
  return (
    <div className="grid gap-3 pb-3">
      <DescriptionList
        items={[
          {
            label: requirement.labelEn ?? 'Security deposit',
            value: requirement.per === 'office' ? `${amount} per office` : amount,
          },
          {
            label: 'Confidence',
            value: requirement.confidence
              ? (CONFIDENCE_LABELS[requirement.confidence] ?? requirement.confidence)
              : 'Not stated',
          },
          {
            label: 'Sources',
            value: requirement.sourceIds.length > 0 ? requirement.sourceIds.join(', ') : 'None',
          },
          {
            label: 'Read on',
            value: requirement.retrievedOn ? formatIsoDate(requirement.retrievedOn) : 'Not stated',
          },
          {
            label: 'Pack',
            value: `Nepal pack ${requirement.packVersion}, next review ${formatIsoDate(requirement.packNextReview)}`,
          },
        ]}
      />
      {requirement.noteEn ? (
        <p className="text-muted-foreground px-4 text-[13px] leading-snug">{requirement.noteEn}</p>
      ) : null}
      {!primary ? (
        <p className="text-muted-foreground px-4 text-[13px] leading-snug">
          This figure is not from a primary source. Check the official site before relying on it.
        </p>
      ) : null}
      {pastReview ? (
        <p className="text-warning px-4 text-[13px] leading-snug" role="note">
          This figure is past its review date and may be out of date. Check the official site.
        </p>
      ) : null}
    </div>
  );
}
