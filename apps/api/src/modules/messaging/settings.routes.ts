import {
  CompleteWhatsAppConnectBodySchema,
  CompleteWhatsAppConnectResultSchema,
  DisconnectWhatsAppBodySchema,
  DisconnectWhatsAppResultSchema,
  StartWhatsAppConnectBodySchema,
  StartWhatsAppConnectResultSchema,
  WhatsAppSettingsSchema,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { findActorMemberId } from '../members';
import {
  completeWhatsAppConnect,
  disconnectWhatsApp,
  readWhatsAppSettings,
  startWhatsAppConnect,
} from './connect.service';
import type { WhatsAppSetup } from './whatsapp-setup';

export interface WhatsAppSettingsDependencies {
  setup: WhatsAppSetup;
  clock: Clock;
}

const attemptResource = (result: { attemptId: string }) => ({
  type: 'whatsapp_connect_attempt',
  id: result.attemptId,
});

/**
 * `/settings/whatsapp`: status for the roles that take enquiries; connect and
 * disconnect for the owner.
 *
 * @returns The routes, for routes.ts
 */
export function whatsAppSettingsRoutes(
  dependencies: WhatsAppSettingsDependencies,
): RegisteredRoute[] {
  const { setup, clock } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/settings/whatsapp',
      action: 'whatsapp.read',
      output: WhatsAppSettingsSchema,
      handler: ({ db }) => readWhatsAppSettings(db, setup),
    }),
    tenantRoute({
      method: 'POST',
      url: '/settings/whatsapp/connect',
      action: 'whatsapp.manage',
      input: { body: StartWhatsAppConnectBodySchema },
      output: StartWhatsAppConnectResultSchema,
      audit: { action: 'whatsapp.connect_start', resource: attemptResource },
      handler: async ({ db, actor, body, sessionCookie }) =>
        startWhatsAppConnect(db, actor, setup, {
          body,
          actorMemberId: await findActorMemberId(db, actor),
          sessionToken: sessionCookie.read(),
          now: clock(),
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/settings/whatsapp/connect/complete',
      action: 'whatsapp.manage',
      input: { body: CompleteWhatsAppConnectBodySchema },
      output: CompleteWhatsAppConnectResultSchema,
      audit: { action: 'whatsapp.connect_complete', resource: attemptResource },
      handler: ({ db, actor, body, sessionCookie, requestId }) =>
        completeWhatsAppConnect(db, actor, setup, {
          body,
          sessionToken: sessionCookie.read(),
          requestId,
          now: clock(),
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/settings/whatsapp/disconnect',
      action: 'whatsapp.manage',
      // Open while suspended: removing a connection is never blocked.
      allowedWhileSuspended: true,
      input: { body: DisconnectWhatsAppBodySchema },
      output: DisconnectWhatsAppResultSchema,
      audit: {
        action: 'whatsapp.disconnect',
        resource: (result) => ({ type: 'channel_account', id: result.channelAccountId }),
      },
      handler: async ({ db, actor, body }) =>
        disconnectWhatsApp(db, {
          body,
          actorMemberId: await findActorMemberId(db, actor),
          now: clock(),
        }),
    }),
  ];
}
