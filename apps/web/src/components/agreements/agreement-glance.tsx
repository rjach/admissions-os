import { Badge, buttonVariants, LoadingState, Section } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ErrorState } from '@/components/states';
import { agreementListQueryOptions } from '@/lib/agreements-api';
import { AGREEMENT_STATUS_LABELS, AGREEMENT_STATUS_TONES } from '@/lib/document-labels';
import { formatDate } from '@/lib/format';

/** Where the student's service agreement stands, on the record's overview. */
export function AgreementGlance({ studentId }: { studentId: string }) {
  const agreements = useInfiniteQuery(agreementListQueryOptions(studentId));
  const current = agreements.data?.pages[0]?.items.find((agreement) => agreement.status !== 'void');
  return (
    <Section
      title="Service agreement"
      actions={
        <Link
          to="/students/$studentId/agreement"
          params={{ studentId }}
          className={buttonVariants({ variant: 'link', size: 'sm' })}
        >
          Open the agreement
        </Link>
      }
    >
      <div className="px-4 py-3.5 text-[13px]">
        {agreements.isPending ? (
          <LoadingState size="sm" label="Loading the agreement" className="justify-start py-0" />
        ) : agreements.isError ? (
          <ErrorState error={agreements.error} onRetry={() => void agreements.refetch()} />
        ) : current ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={AGREEMENT_STATUS_TONES[current.status]} dot>
              {AGREEMENT_STATUS_LABELS[current.status]}
            </Badge>
            <span className="text-muted-foreground">
              {current.signedAt
                ? `Signed ${formatDate(current.signedAt)}`
                : `Generated ${formatDate(current.generatedAt)}`}
            </span>
          </div>
        ) : (
          <p className="text-muted-foreground">
            Not generated yet. A signed agreement is needed before the student moves to documents.
          </p>
        )}
      </div>
    </Section>
  );
}
