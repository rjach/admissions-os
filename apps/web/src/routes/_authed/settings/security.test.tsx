import { SUPPORT_READ_ONLY_MESSAGE } from '@aos/shared';
import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  sessionAs,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { illustrationIn, page } from '@/test/synthetic-records';
import { SECURITY_SETTINGS, SUPPORT_REQUEST_ID, supportRequest } from '@/test/synthetic-settings';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const SETTINGS = 'GET /settings/security';
const SAVE = 'PUT /settings/security';
const REQUESTS = 'GET /support-access-requests';
const APPROVE = `POST /support-access-requests/${SUPPORT_REQUEST_ID}/approve`;
const DENY = `POST /support-access-requests/${SUPPORT_REQUEST_ID}/deny`;
const END = `POST /support-access-requests/${SUPPORT_REQUEST_ID}/end`;
const DECIDED = ok({ requestId: SUPPORT_REQUEST_ID });
const ASKED_LABEL = /request of/;

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION) {
  return {
    'GET /auth/session': ok(session),
    [SETTINGS]: ok(SECURITY_SETTINGS),
    [REQUESTS]: page([supportRequest()]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

async function openForm() {
  return within(
    await screen.findByRole('form', { name: 'Sessions and invites' }, FIRST_RENDER_WAIT),
  );
}

describe('the security page', () => {
  it('shows the loading state while the settings load', async () => {
    fakeApi(routes({ [SETTINGS]: 'never' }));
    renderApp('/settings/security');
    expect(
      await screen.findByRole('status', { name: 'Loading security settings' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows the error state without the server’s words', async () => {
    fakeApi(routes({ [SETTINGS]: apiError('internal') }));
    renderApp('/settings/security');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows no access to finance and asks the API nothing', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'finance' })));
    renderApp('/settings/security');
    expect(
      await screen.findByRole('heading', { name: /do not have access/ }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(api.callsTo(SETTINGS)).toHaveLength(0);
  });

  it('shows two-factor as always on, with nothing to switch off', async () => {
    fakeApi(routes());
    renderApp('/settings/security');
    expect(await screen.findByText('Always on', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('saves a shorter timeout and a new domain together', async () => {
    const api = fakeApi(routes({ [SAVE]: ok({ organisationId: 'org-a' }) }));
    renderApp('/settings/security');
    const form = await openForm();
    await chooseOption(form.getByLabelText('Sign staff out after'), '4 hours');
    fireEvent.change(form.getByLabelText('Allowed email domains for invites'), {
      target: { value: ' Second.Synthetic.Invalid ' },
    });
    fireEvent.click(form.getByRole('button', { name: 'Add domain' }));
    expect(form.getByText('second.synthetic.invalid')).toBeInTheDocument();
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.callsTo(SAVE)[0]?.body).toEqual({
        staffIdleTimeoutHours: 4,
        allowedEmailDomains: ['synthetic.invalid', 'second.synthetic.invalid'],
      }),
    );
    expect(await screen.findByText('Security settings saved')).toBeInTheDocument();
  });

  it('removes a domain from the list', async () => {
    const api = fakeApi(routes({ [SAVE]: ok({ organisationId: 'org-a' }) }));
    renderApp('/settings/security');
    const form = await openForm();
    fireEvent.click(form.getByRole('button', { name: 'Remove synthetic.invalid' }));
    expect(form.getByText(/Invites can go to any email address/)).toBeInTheDocument();
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.callsTo(SAVE)[0]?.body).toEqual({
        staffIdleTimeoutHours: 12,
        allowedEmailDomains: [],
      }),
    );
  });

  it('warns against free email providers under the domain field', async () => {
    fakeApi(routes());
    renderApp('/settings/security');
    const form = await openForm();
    expect(form.getByLabelText('Allowed email domains for invites')).toHaveAccessibleDescription(
      /Do not add gmail.com or other free email providers: anyone with an address there could be invited./,
    );
  });

  it.each([
    ['@synthetic.invalid', /without @/],
    ['*.synthetic.invalid', /without @/],
    ['synthetic.invalid', 'This domain is already listed.'],
    [
      'Gmail.com',
      'gmail.com is a free email provider: anyone with an address there could be invited. Add your consultancy’s own domain.',
    ],
    [
      'proton.me',
      'proton.me is a free email provider: anyone with an address there could be invited. Add your consultancy’s own domain.',
    ],
  ])('refuses the domain %s with a reason under the field', async (typed, reason) => {
    fakeApi(routes());
    renderApp('/settings/security');
    const form = await openForm();
    fireEvent.change(form.getByLabelText('Allowed email domains for invites'), {
      target: { value: typed },
    });
    fireEvent.click(form.getByRole('button', { name: 'Add domain' }));
    expect(form.getByText(reason)).toBeInTheDocument();
  });

  it('refuses an eleventh domain', async () => {
    const ten = Array.from({ length: 10 }, (_, index) => `d${String(index)}.synthetic.invalid`);
    fakeApi(routes({ [SETTINGS]: ok({ ...SECURITY_SETTINGS, allowedEmailDomains: ten }) }));
    renderApp('/settings/security');
    const form = await openForm();
    fireEvent.change(form.getByLabelText('Allowed email domains for invites'), {
      target: { value: 'eleven.synthetic.invalid' },
    });
    fireEvent.click(form.getByRole('button', { name: 'Add domain' }));
    expect(form.getByText(/up to 10 domains/)).toBeInTheDocument();
  });

  it('links the open data request counts to their lists', async () => {
    fakeApi(routes());
    renderApp('/settings/security');
    expect(await screen.findByRole('link', { name: '2 open' }, FIRST_RENDER_WAIT)).toHaveAttribute(
      'href',
      '/compliance/data-requests',
    );
    expect(screen.getByRole('link', { name: '1 open' })).toHaveAttribute('href', '/settings/data');
  });
});

describe('support access on the security page', () => {
  it('says there are no requests, with a picture', async () => {
    fakeApi(routes({ [REQUESTS]: page([]) }));
    renderApp('/settings/security');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No support requests' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('lists a request with its reason, length and state', async () => {
    fakeApi(routes());
    renderApp('/settings/security');
    const list = await screen.findByRole('list', { name: 'Support requests' }, FIRST_RENDER_WAIT);
    expect(
      within(list).getByText('Synthetic reason: the owner asked why a checklist is empty.'),
    ).toBeInTheDocument();
    expect(within(list).getByText(/for 1 hour 30 minutes/)).toBeInTheDocument();
    expect(within(list).getByText('Waiting for you')).toBeInTheDocument();
  });

  it('approves only after a confirmation that says what support can and cannot do', async () => {
    const api = fakeApi(routes({ [APPROVE]: DECIDED }));
    renderApp('/settings/security');
    fireEvent.click(
      await screen.findByRole('button', { name: /^Approve the request of/ }, FIRST_RENDER_WAIT),
    );
    const dialog = within(
      await screen.findByRole('alertdialog', { name: 'Approve support access?' }),
    );
    expect(dialog.getByText(/for 1 hour 30 minutes from now/)).toBeInTheDocument();
    // The same date and 24-hour time the list and the support banner use.
    expect(
      dialog.getByText(/until about \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}\./),
    ).toBeInTheDocument();
    const text = dialog.getByText(/Support will see what you see as owner/);
    expect(text).toHaveTextContent(
      /students, leads, notes, fees, agreements and WhatsApp conversations/,
    );
    expect(text).toHaveTextContent(
      /will not see sealed values such as passport numbers, open or download document files, export, or change anything/,
    );
    expect(text).toHaveTextContent(
      /Every page they open, and every page they are refused, is recorded in your audit log/,
    );
    expect(api.callsTo(APPROVE)).toHaveLength(0);
    fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.callsTo(APPROVE)[0]?.body).toEqual({}));
    expect(await screen.findByText('Support access approved')).toBeInTheDocument();
  });

  it('reads the session again after a decision, so the waiting count on Security drops', async () => {
    const api = fakeApi(routes({ [APPROVE]: DECIDED }));
    renderApp('/settings/security');
    fireEvent.click(
      await screen.findByRole('button', { name: /^Approve the request of/ }, FIRST_RENDER_WAIT),
    );
    const dialog = within(
      await screen.findByRole('alertdialog', { name: 'Approve support access?' }),
    );
    const sessionReads = api.callsTo('GET /auth/session').length;
    fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(api.callsTo('GET /auth/session').length).toBeGreaterThan(sessionReads),
    );
  });

  it('drops the waiting count beside Security once the request is decided', async () => {
    const api = fakeApi(
      routes({ [APPROVE]: DECIDED }, { ...OWNER_SESSION, waitingSupportRequests: 1 }),
    );
    renderApp('/settings/security');
    expect(
      await screen.findByRole(
        'link',
        { name: 'Security, 1 support request waiting' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    api.answer('GET /auth/session', ok({ ...OWNER_SESSION, waitingSupportRequests: 0 }));
    fireEvent.click(screen.getByRole('button', { name: /^Approve the request of/ }));
    const dialog = within(
      await screen.findByRole('alertdialog', { name: 'Approve support access?' }),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('link', { name: 'Security' })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Security, 1 support request waiting' }),
    ).not.toBeInTheDocument();
  });

  it('links to the audit log filtered to support’s reads and refusals', async () => {
    fakeApi(routes());
    renderApp('/settings/security');
    expect(
      await screen.findByRole('link', { name: 'Pages support opened' }, FIRST_RENDER_WAIT),
    ).toHaveAttribute('href', '/compliance/audit?action=support.read');
    expect(screen.getByRole('link', { name: 'Pages support was refused' })).toHaveAttribute(
      'href',
      '/compliance/audit?action=support.refused',
    );
  });

  it('denies a request after a confirmation', async () => {
    const api = fakeApi(routes({ [DENY]: DECIDED }));
    renderApp('/settings/security');
    fireEvent.click(
      await screen.findByRole('button', { name: /^Deny the request of/ }, FIRST_RENDER_WAIT),
    );
    const dialog = within(await screen.findByRole('alertdialog', { name: 'Deny support access?' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(api.callsTo(DENY)).toHaveLength(1));
  });

  it('ends active access early after a confirmation', async () => {
    const active = supportRequest({
      state: 'active',
      decidedBy: { id: 'u-owner', name: 'Synthetic Owner' },
      decidedAt: '2026-12-10T04:05:00.000Z',
      accessEndsAt: '2026-12-10T05:35:00.000Z',
    });
    const api = fakeApi(routes({ [REQUESTS]: page([active]), [END]: DECIDED }));
    renderApp('/settings/security');
    expect(
      await screen.findByText(/^Support may read until/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole('button', { name: /^End access for the/ }, FIRST_RENDER_WAIT),
    );
    const dialog = within(
      await screen.findByRole('alertdialog', { name: 'End support access now?' }),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'End access' }));
    await waitFor(() => expect(api.callsTo(END)).toHaveLength(1));
  });

  it('says a request changed when the decision conflicts, never the server’s words', async () => {
    fakeApi(routes({ [APPROVE]: apiError('conflict') }));
    renderApp('/settings/security');
    fireEvent.click(
      await screen.findByRole('button', { name: /^Approve the request of/ }, FIRST_RENDER_WAIT),
    );
    const dialog = within(await screen.findByRole('alertdialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
    expect(await dialog.findByText(/This request has changed/)).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('offers no decisions and no settings form in a support session', async () => {
    const support = sessionAs({ support: { accessEndsAt: '2026-12-10T12:00:00.000Z' } });
    fakeApi(routes({}, support));
    renderApp('/settings/security');
    await screen.findByRole('list', { name: 'Support requests' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: ASKED_LABEL })).not.toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Sessions and invites' })).not.toBeInTheDocument();
  });

  it('gives the read-only sentence when support’s change is refused', async () => {
    fakeApi(routes({ [SAVE]: apiError('support_read_only') }));
    renderApp('/settings/security');
    const form = await openForm();
    await chooseOption(form.getByLabelText('Sign staff out after'), '1 hour');
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    expect(await form.findByRole('alert')).toHaveTextContent(SUPPORT_READ_ONLY_MESSAGE);
  });
});
