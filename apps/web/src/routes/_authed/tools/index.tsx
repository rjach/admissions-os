import { can } from '@aos/shared';
import { Badge, cn, Crumb, Page, PageHeader } from '@aos/ui';
import { createFileRoute, Link } from '@tanstack/react-router';
import {
  Calculator,
  CalendarDays,
  FileCheck,
  FileText,
  Languages,
  Link2,
  ShieldCheck,
  Stamp,
  type LucideIcon,
} from 'lucide-react';
import { PageNoAccess } from '@/components/page-states';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Tools</Crumb>;

interface Tool {
  title: string;
  description: string;
  icon: LucideIcon;
  /** Absent while the tool is not built. */
  to?:
    | '/tools/quick-links'
    | '/tools/noc'
    | '/tools/visa-charge'
    | '/tools/student-visa'
    | '/tools/english'
    | '/tools/date-converter'
    | '/tools/renewals'
    | '/compliance/reports'
    | '/students'
    | '/visa'
    | '/tools/quote';
  action?: 'fee.read';
}

const TOOLS: readonly Tool[] = [
  {
    title: 'Quick links',
    description: 'Official pages for Australia and Nepal in one place.',
    icon: Link2,
    to: '/tools/quick-links',
  },
  {
    title: 'NOC checklist',
    description: 'What to bring for a No Objection Certificate, and the fee.',
    icon: FileCheck,
    to: '/tools/noc',
  },
  {
    title: 'Visa charge',
    description: 'The student visa application charge.',
    icon: Stamp,
    to: '/tools/visa-charge',
  },
  {
    title: 'Document checklist',
    description: 'Open a student to build a checklist from their situation and country packs.',
    icon: FileCheck,
    to: '/students',
  },
  {
    title: 'Student visa checker',
    description: 'Read the sourced subclass 500 application and family rules.',
    icon: ShieldCheck,
    to: '/tools/student-visa',
  },
  {
    title: 'Funds worksheet',
    description: 'Open a visa case to compare required funds with evidence on file.',
    icon: Calculator,
    to: '/visa',
  },
  {
    title: 'Licence renewals',
    description: 'Count down to each office’s licence and deposit dates.',
    icon: CalendarDays,
    to: '/tools/renewals',
  },
  {
    title: 'Quote builder',
    description: 'Prepare a student fee quote with third-party costs and VAT.',
    icon: FileText,
    to: '/tools/quote',
    action: 'fee.read',
  },
  {
    title: 'BS and AD dates',
    description: 'Convert document dates between the two calendars.',
    icon: CalendarDays,
    to: '/tools/date-converter',
  },
  {
    title: 'English requirement',
    description: 'Test scores accepted for the student visa.',
    icon: Languages,
    to: '/tools/english',
  },
  {
    title: 'Quarterly report worksheet',
    description: 'Open the compliance report builder for the ministry figures.',
    icon: FileText,
    to: '/compliance/reports',
  },
  {
    title: 'Visa processing times',
    description: 'Published timing data once a reliable update process is in place.',
    icon: CalendarDays,
  },
  {
    title: 'Visa guide',
    description: 'Reviewed reference pages for student related visas.',
    icon: FileText,
  },
  {
    title: 'Course and provider search',
    description: 'Search the public CRICOS register after an import is available.',
    icon: ShieldCheck,
  },
  {
    title: 'Regional areas lookup',
    description: 'Official postcode reference for regional areas.',
    icon: Link2,
  },
  {
    title: 'Résumé builder',
    description: 'Format a student’s own entered history as a CV.',
    icon: FileText,
  },
];

/** `/tools`: small lookups and calculators that need no student record. */
export const Route = createFileRoute('/_authed/tools/')({
  head: () => pageHead('Tools'),
  component: ToolsScreen,
});

function ToolCard({ tool }: { tool: Tool }) {
  const Icon = tool.icon;
  const body = (
    <>
      <span className="flex items-center justify-between gap-3">
        <Icon aria-hidden="true" className="text-muted-foreground size-5" />
        <Badge tone="outline">{tool.to ? 'Office' : 'Coming soon'}</Badge>
      </span>
      <span className="mt-4 block text-sm font-semibold">{tool.title}</span>
      <span className="text-muted-foreground mt-1 block text-[13px] leading-relaxed">
        {tool.description}
      </span>
    </>
  );
  const surface = 'block h-full rounded-lg p-5';
  return (
    <li>
      {tool.to ? (
        <Link
          to={tool.to}
          className={cn(
            surface,
            'bg-card shadow-raised hover:bg-muted/50 focus-visible:ring-ring active:bg-muted outline-none transition-colors focus-visible:ring-2',
          )}
        >
          {body}
        </Link>
      ) : (
        <div className={cn(surface, 'border border-dashed')}>{body}</div>
      )}
    </li>
  );
}

function ToolsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'tool.read')) return <PageNoAccess crumbs={crumbs} />;
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Tools"
        description="Reference tools and shortcuts to student, visa and office records. Student-specific work stays with its record."
      />
      <ul aria-label="Tools" className="grid gap-3 sm:grid-cols-2">
        {TOOLS.filter((tool) => !tool.action || can(role, tool.action)).map((tool) => (
          <ToolCard key={tool.title} tool={tool} />
        ))}
      </ul>
    </Page>
  );
}
