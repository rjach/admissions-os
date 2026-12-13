import { can, type Role, type SecuritySettings } from '@aos/shared';
import { Badge, Crumb, DescriptionList, Page, PageHeader, Section } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { FormPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { SecurityForm } from '@/components/security/security-form';
import { SupportAccessSection } from '@/components/security/support-access';
import { securitySettingsQueryOptions, supportRequestsQueryOptions } from '@/lib/security-api';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>Security</Crumb>
  </>
);

/**
 * `/settings/security`: two-factor (always on), how long staff stay signed
 * in, which domains invites may go to, open data requests, and Admissions
 * OS support's requests for access. The owner's page.
 */
export const Route = createFileRoute('/_authed/settings/security')({
  head: () => pageHead('Security', 'Settings'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    const { role } = context.session;
    if (!can(role, 'security_settings.read')) return;
    await Promise.all([
      context.queryClient.query(securitySettingsQueryOptions),
      can(role, 'support_access.read')
        ? context.queryClient.infiniteQuery(supportRequestsQueryOptions)
        : undefined,
    ]);
  },
  pendingComponent: () => (
    <FormPageSkeleton crumbs={crumbs} label="Loading security settings" fields={4} />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} width="narrow" />,
  component: SecurityScreen,
});

function SecurityScreen() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  if (!can(session.role, 'security_settings.read')) return <PageNoAccess crumbs={crumbs} />;
  return <SecurityBody role={session.role} inSupportSession={Boolean(session.support)} />;
}

const LINK_CLASS = 'text-primary-ink font-medium hover:underline';

function DataRequestCounts({ settings, role }: { settings: SecuritySettings; role: Role }) {
  const student = `${String(settings.openStudentDataRequests)} open`;
  const organisation = `${String(settings.openOrganisationDataRequests)} open`;
  return (
    <DescriptionList
      items={[
        {
          label: 'Students’ correction and deletion requests',
          value: can(role, 'data_request.manage') ? (
            <Link to="/compliance/data-requests" className={LINK_CLASS}>
              {student}
            </Link>
          ) : (
            student
          ),
        },
        {
          label: 'Your organisation’s export and deletion requests',
          value: (
            <Link to="/settings/data" className={LINK_CLASS}>
              {organisation}
            </Link>
          ),
        },
      ]}
    />
  );
}

function SecurityBody({ role, inSupportSession }: { role: Role; inSupportSession: boolean }) {
  const { data: settings } = useSuspenseQuery(securitySettingsQueryOptions);
  const canUpdate = can(role, 'security_settings.update') && !inSupportSession;
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Security"
        description="Who can join your organisation, how long staff stay signed in, and who else can read your records."
      />
      <div className="grid gap-10">
        <Section title="Two-factor sign-in">
          <div className="flex flex-wrap items-start gap-3 p-4">
            <p className="min-w-0 flex-1 basis-60 text-[13px] leading-relaxed">
              Everyone in your organisation signs in with a password and a code from an
              authenticator app. This is always on and cannot be turned off.
            </p>
            <Badge tone="success" dot>
              Always on
            </Badge>
          </div>
        </Section>
        <Section
          title="Sessions and invites"
          description="These apply to staff. Students sign in to the portal separately."
          card={false}
        >
          {canUpdate ? (
            <SecurityForm settings={settings} />
          ) : (
            <div className="bg-card shadow-raised rounded-lg">
              <DescriptionList
                items={[
                  {
                    label: 'Sign staff out after',
                    value:
                      settings.staffIdleTimeoutHours === 1
                        ? '1 hour without use'
                        : `${String(settings.staffIdleTimeoutHours)} hours without use`,
                  },
                  {
                    label: 'Allowed email domains',
                    value:
                      settings.allowedEmailDomains.length > 0
                        ? settings.allowedEmailDomains.join(', ')
                        : 'Any domain',
                  },
                ]}
              />
            </div>
          )}
        </Section>
        <Section
          title="Data requests"
          description="Requests still open. Open each list to act on them."
        >
          <DataRequestCounts settings={settings} role={role} />
        </Section>
        {can(role, 'support_access.read') ? (
          <SupportAccessSection
            canDecide={can(role, 'support_access.decide') && !inSupportSession}
            canReadAudit={can(role, 'audit.read')}
          />
        ) : null}
      </div>
    </Page>
  );
}
