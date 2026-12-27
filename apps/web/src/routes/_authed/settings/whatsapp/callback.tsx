import { can } from '@aos/shared';
import { Crumb, Page } from '@aos/ui';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { PageNoAccess } from '@/components/page-states';
import { ConnectCallback, readConnectReturn } from '@/components/whatsapp/connect-callback';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>WhatsApp</Crumb>
  </>
);

/**
 * `/settings/whatsapp/callback`: where Meta sends the popup with a code and
 * the state. No loader and no validateSearch: the code is read once from the
 * raw address, the address is replaced without it, and it is never logged.
 */
export const Route = createFileRoute('/_authed/settings/whatsapp/callback')({
  head: () => pageHead('WhatsApp', 'Settings'),
  component: ConnectCallbackScreen,
});

function ConnectCallbackScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'whatsapp.manage')) return <PageNoAccess crumbs={crumbs} />;
  return <ConnectCallbackBody />;
}

function ConnectCallbackBody() {
  const router = useRouter();
  const navigate = useNavigate();
  const [received] = useState(() => readConnectReturn(router.state.location.searchStr));

  useEffect(() => {
    if (router.state.location.searchStr === '') return;
    // The code must not stay in the address bar, the history or a copied link.
    void navigate({ to: '/settings/whatsapp/callback', replace: true });
  }, [router, navigate]);

  return (
    <Page crumbs={crumbs} width="narrow">
      <ConnectCallback received={received} />
    </Page>
  );
}
