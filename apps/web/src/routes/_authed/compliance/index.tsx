import { can, type ComplianceFlagCode, type Role } from '@aos/shared';
import {
  Badge,
  buttonVariants,
  Crumb,
  formatIsoDate,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
} from '@aos/ui';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { BoardSkeleton } from '@/components/compliance/compliance-skeletons';
import { PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { boardQueryOptions, latestReportQueryOptions } from '@/lib/compliance-api';
import {
  DATE_STATUS_LABELS,
  DATE_STATUS_TONES,
  FLAG_TEXT,
  REPORT_KIND_LABELS,
} from '@/lib/compliance-labels';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Compliance</Crumb>;
const LINK_CLASS = buttonVariants({ variant: 'secondary', size: 'sm' });

/** `/compliance`: what the consultancy's records show today, and where to act. */
export const Route = createFileRoute('/_authed/compliance/')({
  head: () => pageHead('Compliance'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    const { role } = context.session;
    if (!can(role, 'compliance.read')) return;
    if (can(role, 'compliance_report.manage')) {
      // The last report is a region of its own and never holds the page.
      void context.queryClient.query(latestReportQueryOptions).catch(ignorePrefetchFailure);
    }
    await context.queryClient.query(boardQueryOptions);
  },
  pendingComponent: () => <BoardSkeleton crumbs={crumbs} />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: BoardScreen,
});

function BoardScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'compliance.read')) return <PageNoAccess crumbs={crumbs} />;
  return <BoardBody role={role} />;
}

/** Flags in the order a person deals with them: the offices first, then the daily work. */
const FLAG_ORDER: readonly ComplianceFlagCode[] = [
  'licence_expired',
  'licence_missing',
  'licence_expiring',
  'deposit_expired',
  'deposit_missing',
  'deposit_expiring',
  'students_without_signed_agreement',
  'invoices_outstanding_over_30_days',
  'counsellors_without_qualification',
  'open_grievances',
];

type Place =
  '/compliance/licences' | '/students' | '/fees' | '/compliance/staff' | '/compliance/grievances';

const FLAG_PLACE: Record<ComplianceFlagCode, { to: Place; label: string }> = {
  licence_missing: { to: '/compliance/licences', label: 'Open licences' },
  licence_expiring: { to: '/compliance/licences', label: 'Open licences' },
  licence_expired: { to: '/compliance/licences', label: 'Open licences' },
  deposit_missing: { to: '/compliance/licences', label: 'Open deposits' },
  deposit_expiring: { to: '/compliance/licences', label: 'Open deposits' },
  deposit_expired: { to: '/compliance/licences', label: 'Open deposits' },
  students_without_signed_agreement: { to: '/students', label: 'Open students' },
  invoices_outstanding_over_30_days: { to: '/fees', label: 'Open invoices' },
  counsellors_without_qualification: { to: '/compliance/staff', label: 'Open the staff register' },
  open_grievances: { to: '/compliance/grievances', label: 'Open grievances' },
};

function BoardBody({ role }: { role: Role }) {
  const { data: board } = useSuspenseQuery(boardQueryOptions);
  const flags = FLAG_ORDER.flatMap((code) => board.flags.filter((flag) => flag.code === code));
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Compliance status"
        description={`What your records show on ${formatIsoDate(board.today)}, worked out when this page opened. It helps you keep records in order; it is not an inspection and does not say a regulator has approved anything.`}
      />
      <div className="grid gap-8">
        <Section
          title="Offices"
          description="The licence and security deposit recorded for each open office."
        >
          {board.branches.length === 0 ? (
            <NoRecordsState
              title="No open offices"
              description="Add your offices under Settings, Branches. Each office needs its own licence and deposit."
            />
          ) : (
            <ul aria-label="Offices" className="divide-y">
              {board.branches.map((row) => (
                <li
                  key={row.branch.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                >
                  <Link
                    to="/compliance/licences"
                    className="min-w-0 flex-1 basis-40 truncate text-sm font-medium hover:underline"
                  >
                    {row.branch.name}
                  </Link>
                  <OfficeStatus
                    label="Licence"
                    status={row.licenceStatus}
                    expiresOn={row.licenceExpiresOn}
                  />
                  <OfficeStatus
                    label="Deposit"
                    status={row.depositStatus}
                    expiresOn={row.depositExpiresOn}
                  />
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Checks" description="Counted from your records each time this page opens.">
          <ul aria-label="Checks" className="divide-y">
            {flags.map((flag) => (
              <FlagRow key={flag.code} flag={flag} />
            ))}
          </ul>
        </Section>
        {can(role, 'compliance_report.manage') ? <LatestReport /> : null}
      </div>
    </Page>
  );
}

function OfficeStatus({
  label,
  status,
  expiresOn,
}: {
  label: string;
  status: keyof typeof DATE_STATUS_LABELS;
  expiresOn: string | null;
}) {
  return (
    <span className="flex items-center gap-2 text-[13px]">
      <span className="text-muted-foreground">{label}</span>
      <Badge tone={DATE_STATUS_TONES[status]} dot>
        {DATE_STATUS_LABELS[status]}
      </Badge>
      {expiresOn && status !== 'missing' ? (
        <span className="text-muted-foreground tabular text-xs">
          {status === 'expired'
            ? `Expired ${formatIsoDate(expiresOn)}`
            : `Until ${formatIsoDate(expiresOn)}`}
        </span>
      ) : null}
    </span>
  );
}

interface Flag {
  code: ComplianceFlagCode;
  count: number;
  partial: boolean;
  records: { type: string; id: string; label: string | null }[];
}

/** Names worth showing under a flag: invoice numbers, colleagues and offices. Students stay unnamed. */
function namedRecords(flag: Flag): string[] {
  return flag.records.flatMap((record) => (record.label ? [record.label] : []));
}

function FlagRow({ flag }: { flag: Flag }) {
  const text = FLAG_TEXT[flag.code];
  const place = FLAG_PLACE[flag.code];
  const clear = flag.count === 0;
  const names = namedRecords(flag);
  const more = flag.count - names.length;
  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-3 sm:flex-nowrap">
      <span
        className={
          clear
            ? 'text-success mt-0.5 flex size-5 shrink-0 items-center justify-center'
            : 'text-warning mt-0.5 flex size-5 shrink-0 items-center justify-center'
        }
      >
        {clear ? (
          <CircleCheck aria-hidden="true" className="size-4" />
        ) : (
          <CircleAlert aria-hidden="true" className="size-4" />
        )}
      </span>
      <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <span className="text-sm font-medium">{text.title}</span>
        <span className="text-muted-foreground text-[13px] leading-snug">
          {clear ? text.clear : text.explanation}
        </span>
        {!clear && names.length > 0 ? (
          <span className="text-muted-foreground text-xs break-words">
            {more > 0 ? `${names.join(', ')} and ${String(more)} more` : names.join(', ')}
          </span>
        ) : null}
      </div>
      <span
        className="tabular w-16 shrink-0 text-right text-sm font-semibold"
        aria-label={flag.partial ? `At least ${String(flag.count)}` : String(flag.count)}
      >
        {flag.partial ? `${String(flag.count)}+` : flag.count}
      </span>
      {clear ? null : (
        <Link to={place.to} className={LINK_CLASS}>
          {place.label}
        </Link>
      )}
    </li>
  );
}

function LatestReport() {
  const latest = useQuery(latestReportQueryOptions);
  return (
    <Section
      title="Last saved report"
      actions={
        <Link to="/compliance/reports" className={LINK_CLASS}>
          Open reports
        </Link>
      }
    >
      {latest.isPending ? (
        <ListSkeleton rows={1} label="Loading the last report" />
      ) : latest.isError ? (
        <ErrorState error={latest.error} onRetry={() => void latest.refetch()} />
      ) : latest.data.items[0] ? (
        <RecordList label="Last saved report">
          <RecordRow className="flex-wrap">
            <span className="min-w-0 flex-1 text-sm font-medium">
              {`${REPORT_KIND_LABELS[latest.data.items[0].kind]} report, ${formatIsoDate(latest.data.items[0].periodStart)} to ${formatIsoDate(latest.data.items[0].periodEnd)}`}
            </span>
            <span className="text-muted-foreground text-[13px]">
              {latest.data.items[0].submittedOn
                ? `Marked submitted on ${formatIsoDate(latest.data.items[0].submittedOn)}`
                : 'Not marked submitted'}
            </span>
          </RecordRow>
        </RecordList>
      ) : (
        <NoRecordsState
          title="No report saved yet"
          description="Choose a period under Reports, check the preview, and save it to keep a copy of what you submit."
        />
      )}
    </Section>
  );
}
