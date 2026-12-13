import { can } from '@aos/shared';
import { Button, Crumb, Page, PageHeader } from '@aos/ui';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { ComingLaterState, NoRecordsState } from '@/components/states';
import { PhoneAppNotice } from '@/components/inbox/phone-app-notice';
import { ConnectWhatsAppDialog } from '@/components/whatsapp/connect-dialog';
import { ConnectAttemptNotice, WhatsAppNumberList } from '@/components/whatsapp/whatsapp-numbers';
import { whatsAppKeys, whatsAppSettingsQueryOptions } from '@/lib/whatsapp-api';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>WhatsApp</Crumb>
  </>
);

/** How long this screen keeps asking for the outcome after Meta's window opened. */
const CONNECT_WAIT_MS = 11 * 60 * 1000;

/**
 * `/settings/whatsapp`: the office's WhatsApp numbers. The owner connects a
 * number through Meta's dialog, disconnects it and fetches its templates;
 * the roles that take enquiries see which numbers are connected.
 */
export const Route = createFileRoute('/_authed/settings/whatsapp/')({
  head: () => pageHead('WhatsApp', 'Settings'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'whatsapp.read')) return;
    await context.queryClient.query(whatsAppSettingsQueryOptions());
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading WhatsApp settings" />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: WhatsAppSettingsScreen,
});

function WhatsAppSettingsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'whatsapp.read')) return <PageNoAccess crumbs={crumbs} />;
  return <WhatsAppSettingsBody canManage={can(role, 'whatsapp.manage')} />;
}

function WhatsAppSettingsBody({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient();
  // Set when Meta's window opens here, so the screen asks for the outcome until it arrives.
  const [waitUntil, setWaitUntil] = useState(0);
  const { data: settings } = useSuspenseQuery(whatsAppSettingsQueryOptions(waitUntil));
  const [connecting, setConnecting] = useState(false);
  const connectButton =
    canManage && settings.available ? (
      <Button onClick={() => setConnecting(true)}>
        <Plus aria-hidden="true" />
        Connect a number
      </Button>
    ) : null;

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="WhatsApp"
        description="Your office’s WhatsApp Business numbers. Messages to them arrive in the Inbox, and replies are sent only when a person presses Send."
        actions={connectButton}
        meta={<PhoneAppNotice />}
      />
      {settings.available ? null : (
        <ComingLaterState
          title="WhatsApp is not set up on this server yet"
          description="The person who runs your Admissions OS server finishes the WhatsApp set-up first. Until then no number can be connected. Leads, students and everything else work as usual."
        />
      )}
      <ConnectAttemptNotice attempt={settings.latestAttempt} />
      {settings.numbers.length > 0 ? (
        <div className="grid gap-3">
          <WhatsAppNumberList numbers={settings.numbers} canManage={canManage} />
          <p className="text-muted-foreground text-[13px] leading-snug">
            Templates are messages Meta approved in advance. Outside the 24-hour reply window, only
            templates can be sent, and only to contacts who opted in. Create them in Meta’s WhatsApp
            Manager, then fetch them here from the number’s menu.
          </p>
        </div>
      ) : settings.available ? (
        <NoRecordsState
          title="No number connected"
          description={
            canManage
              ? 'Connect your office’s WhatsApp Business number. Enquiries to it then arrive in the Inbox and become leads.'
              : 'The owner connects the office’s WhatsApp Business number. Enquiries to it then arrive in the Inbox.'
          }
          action={connectButton}
        />
      ) : null}
      {connecting ? (
        <ConnectWhatsAppDialog
          onStarted={() => {
            setWaitUntil(Date.now() + CONNECT_WAIT_MS);
            void queryClient.invalidateQueries({ queryKey: whatsAppKeys.settings() });
          }}
          onClose={() => setConnecting(false)}
        />
      ) : null}
    </Page>
  );
}
