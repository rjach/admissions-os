import {
  ConsentChangeResultSchema,
  ConsentNoticeSchema,
  DataRequestChangeResultSchema,
  pageOf,
  PortalAgreementSchema,
  PortalAgreementSignedSchema,
  PortalApplicationsSchema,
  PortalChecklistSchema,
  PortalCodeSentResultSchema,
  PortalComplaintResultSchema,
  PortalHomeSchema,
  PortalMessageChangeResultSchema,
  PortalMessageSchema,
  PortalPaymentsSchema,
  PortalPrivacyExportSchema,
  PortalPrivacySchema,
  PortalProfileChangeResultSchema,
  PortalProfileSchema,
  PortalSignedInResultSchema,
  PortalSignedOutResultSchema,
  PortalSignInStartResultSchema,
  PortalSponsorListSchema,
  UploadCompletionSchema,
  UploadTicketSchema,
  type GiveConsentBody,
  type UpdatePortalProfileBody,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type * as z from 'zod/mini';
import { apiRequest } from './api-client';
import { PORTAL_KEY } from './me-query';
import { pollUploadCheck, type UploadChecker } from './upload-polling';

/** Messages per page of the conversation. */
const MESSAGE_PAGE_SIZE = 20;

/** Query keys of the portal, one per page's data. */
export const portalKeys = {
  all: [PORTAL_KEY] as const,
  me: [PORTAL_KEY, 'me'] as const,
  notice: [PORTAL_KEY, 'notice'] as const,
  home: [PORTAL_KEY, 'home'] as const,
  profile: [PORTAL_KEY, 'profile'] as const,
  documents: [PORTAL_KEY, 'documents'] as const,
  sponsorList: [PORTAL_KEY, 'sponsor-list'] as const,
  agreement: [PORTAL_KEY, 'agreement'] as const,
  payments: [PORTAL_KEY, 'payments'] as const,
  applications: [PORTAL_KEY, 'applications'] as const,
  messages: [PORTAL_KEY, 'messages'] as const,
  privacy: [PORTAL_KEY, 'privacy'] as const,
};

const read =
  <TResponse>(path: string, schema: z.ZodMiniType<TResponse>) =>
  ({ signal }: { signal: AbortSignal }) =>
    apiRequest(path, schema, { signal });

export const noticeQuery = queryOptions({
  queryKey: portalKeys.notice,
  queryFn: read('/portal/consent/notice', ConsentNoticeSchema),
});
export const homeQuery = queryOptions({
  queryKey: portalKeys.home,
  queryFn: read('/portal/home', PortalHomeSchema),
});
export const profileQuery = queryOptions({
  queryKey: portalKeys.profile,
  queryFn: read('/portal/profile', PortalProfileSchema),
});
export const documentsQuery = queryOptions({
  queryKey: portalKeys.documents,
  queryFn: read('/portal/documents', PortalChecklistSchema),
});
export const sponsorListQuery = queryOptions({
  queryKey: portalKeys.sponsorList,
  queryFn: read('/portal/sponsor-list', PortalSponsorListSchema),
});
export const agreementQuery = queryOptions({
  queryKey: portalKeys.agreement,
  queryFn: read('/portal/agreement', PortalAgreementSchema),
});
export const paymentsQuery = queryOptions({
  queryKey: portalKeys.payments,
  queryFn: read('/portal/payments', PortalPaymentsSchema),
});
export const applicationsQuery = queryOptions({
  queryKey: portalKeys.applications,
  queryFn: read('/portal/applications', PortalApplicationsSchema),
});
export const privacyQuery = queryOptions({
  queryKey: portalKeys.privacy,
  queryFn: read('/portal/privacy', PortalPrivacySchema),
});

/** The conversation, newest page first. Reading it marks the consultancy's messages as read. */
export const messagesQuery = infiniteQueryOptions({
  queryKey: portalKeys.messages,
  initialPageParam: null as string | null,
  queryFn: ({ pageParam, signal }) => {
    const search = new URLSearchParams({ limit: String(MESSAGE_PAGE_SIZE) });
    if (pageParam) search.set('cursor', pageParam);
    return apiRequest(`/portal/messages?${search.toString()}`, pageOf(PortalMessageSchema), {
      signal,
    });
  },
  getNextPageParam: (page) => page.nextCursor,
});

/** POSTs that take no input send {}, as apps/web does: the API refuses an empty JSON body. */
const NO_INPUT = {};

const post = <TResponse>(
  path: string,
  schema: z.ZodMiniType<TResponse>,
  body: unknown = NO_INPUT,
) => apiRequest(path, schema, { method: 'POST', body });

/** Sign-in steps. Each sets or clears the HttpOnly portal cookie; nothing is stored here. */
export const portalAuth = {
  startInvite: (token: string) =>
    post('/portal/auth/invite/start', PortalCodeSentResultSchema, { token }),
  verifyInvite: (body: { token: string; code: string }) =>
    post('/portal/auth/invite/verify', PortalSignedInResultSchema, body),
  startSignIn: (body: { organisationId: string; email: string }) =>
    post('/portal/auth/sign-in/start', PortalSignInStartResultSchema, body),
  verifySignIn: (body: { organisationId: string; email: string; code: string }) =>
    post('/portal/auth/sign-in/verify', PortalSignedInResultSchema, body),
  signOut: () => post('/portal/auth/sign-out', PortalSignedOutResultSchema),
};

/** Changes the student makes. Each is audited by the API. */
export const portalChanges = {
  giveConsent: (body: GiveConsentBody) => post('/portal/consent', ConsentChangeResultSchema, body),
  withdrawConsent: () => post('/portal/consent/withdraw', ConsentChangeResultSchema),
  changeAiReading: (aiReadingAccepted: boolean) =>
    post('/portal/consent/ai-reading', ConsentChangeResultSchema, { aiReadingAccepted }),
  saveProfile: (body: UpdatePortalProfileBody) =>
    apiRequest('/portal/profile', PortalProfileChangeResultSchema, { method: 'PUT', body }),
  changeLanguage: (preferredLanguage: 'en' | 'ne') =>
    apiRequest('/portal/profile/language', PortalProfileChangeResultSchema, {
      method: 'PATCH',
      body: { preferredLanguage },
    }),
  signAgreement: (agreementId: string, typedName: string) =>
    post(`/portal/agreement/${agreementId}/sign`, PortalAgreementSignedSchema, {
      typedName,
      confirmRead: true,
    }),
  sendMessage: (body: string) =>
    post('/portal/messages', PortalMessageChangeResultSchema, { body }),
  raiseComplaint: (summary: string) =>
    post('/portal/complaints', PortalComplaintResultSchema, { summary }),
  requestDataChange: (body: { kind: 'correction' | 'deletion'; details: string }) =>
    post('/portal/privacy/requests', DataRequestChangeResultSchema, body),
  exportData: () => apiRequest('/portal/privacy/export', PortalPrivacyExportSchema),
  requestUploadTicket: (checklistItemId: string) =>
    post(`/portal/documents/${checklistItemId}/uploads`, UploadTicketSchema),
};

function readUploadCheck(documentId: string, signal?: AbortSignal) {
  return apiRequest(`/portal/documents/uploads/${documentId}/check`, UploadCompletionSchema, {
    ...(signal ? { signal } : {}),
  });
}

/** Completes a student's upload and waits for its check, which runs as a background job. */
export const portalUploadChecker: UploadChecker = {
  completeAndCheck: async (documentId, signal) => {
    const completion = await post(
      `/portal/documents/uploads/${documentId}/complete`,
      UploadCompletionSchema,
    );
    if (completion.outcome !== 'pending') return completion;
    return pollUploadCheck((readSignal) => readUploadCheck(documentId, readSignal), signal);
  },
  waitForCheck: (documentId) => pollUploadCheck((signal) => readUploadCheck(documentId, signal)),
};
