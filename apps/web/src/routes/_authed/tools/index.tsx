import { can } from '@aos/shared';
import { Badge, cn, Crumb, Page, PageHeader } from '@aos/ui';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Calculator, FileCheck, Languages, Link2, Stamp, type LucideIcon } from 'lucide-react';
import { PageNoAccess } from '@/components/page-states';

const crumbs = <Crumb current>Tools</Crumb>;

interface Tool {
  title: string;
  description: string;
  icon: LucideIcon;
  /** Absent while the tool is not built. */
  to?: '/tools/quick-links' | '/tools/noc' | '/tools/visa-charge' | '/tools/quote';
  /** Set when the tool reads more than the lookups everyone may read. */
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
    title: 'Quote builder',
    description: 'What a student would pay, from your fee schedule and the official charges.',
    icon: Calculator,
    to: '/tools/quote',
    action: 'fee.read',
  },
  {
    title: 'English requirement',
    description: 'Test scores accepted for the student visa.',
    icon: Languages,
  },
];

/** `/tools`: small lookups and calculators that need no student record. */
export const Route = createFileRoute('/_authed/tools/')({
  component: ToolsScreen,
});

function ToolCard({ tool }: { tool: Tool }) {
  const Icon = tool.icon;
  const body = (
    <>
      <span className="flex items-center justify-between gap-3">
        <Icon aria-hidden="true" className="text-muted-foreground size-5" />
        {tool.to ? null : <Badge tone="outline">Coming soon</Badge>}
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
        description="Quick answers for the front desk and counsellors. Nothing here is saved to a student."
      />
      <ul aria-label="Tools" className="grid gap-3 sm:grid-cols-2">
        {TOOLS.filter((tool) => !tool.action || can(role, tool.action)).map((tool) => (
          <ToolCard key={tool.title} tool={tool} />
        ))}
      </ul>
    </Page>
  );
}
