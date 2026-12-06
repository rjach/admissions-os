import { chooseDatePreset, chooseSegment, openMenu } from '@aos/ui/test';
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
import {
  illustrationIn,
  LOOKUPS,
  page,
  PROVIDER_ID,
  providerOf,
  providerRowOf,
  REGISTRATION_CHECK,
} from '@/test/synthetic-records';

const DETAIL = `/providers/${PROVIDER_ID}`;

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    'GET /providers': page([providerRowOf()]),
    [`GET ${DETAIL}`]: ok(providerOf()),
    [`GET ${DETAIL}/registration-checks`]: page([REGISTRATION_CHECK]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('providers list', () => {
  it('lists providers with their code and whether they take applications', async () => {
    fakeApi(
      routes({
        'GET /providers': page([
          providerRowOf(),
          providerRowOf({
            id: '00000000000000000000aa02',
            name: 'Synthetic College',
            registration: null,
            gates: ['registration_missing', 'agreement_missing'],
          }),
        ]),
      }),
    );
    renderApp('/providers');
    const list = await screen.findByRole('list', { name: 'Providers' });
    expect(
      within(list).getByRole('link', { name: 'Synthetic Institute of Study' }),
    ).toBeInTheDocument();
    expect(within(list).getByText(/Code SYNTH-000/)).toBeInTheDocument();
    expect(within(list).getByText('Open for applications')).toBeInTheDocument();
    expect(within(list).getByText('2 steps before applications')).toBeInTheDocument();
  });

  it('shows a manager an empty state with a picture and the way to add one', async () => {
    fakeApi(routes({ 'GET /providers': page([]) }));
    renderApp('/providers');
    const heading = await screen.findByRole('heading', { name: 'No providers yet' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(
      within(stateOf(heading)).getByRole('button', { name: 'New provider' }),
    ).toBeInTheDocument();
  });

  it('gives a counsellor the list without any way to change it', async () => {
    fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) }));
    renderApp('/providers');
    await screen.findByRole('list', { name: 'Providers' });
    expect(screen.queryByRole('button', { name: 'New provider' })).not.toBeInTheDocument();
  });

  it('tells finance they have no access, without asking the API', async () => {
    const api = fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'finance' })) }));
    renderApp('/providers');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /providers')).toHaveLength(0);
  });

  it('shows an error with a retry, never the server’s words', async () => {
    const api = fakeApi(routes({ 'GET /providers': apiError('internal') }));
    renderApp('/providers');
    const heading = await screen.findByRole('heading', { name: 'Something went wrong' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    api.answer('GET /providers', page([providerRowOf()]));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'Providers' })).toBeInTheDocument();
  });

  it('switches to archived providers', async () => {
    const api = fakeApi(routes({ 'GET /providers?status=archived': page([]) }));
    renderApp('/providers');
    await screen.findByRole('list', { name: 'Providers' });
    chooseSegment('Archived');
    expect(
      await screen.findByRole('heading', { name: 'No archived providers' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /providers?status=archived')).toHaveLength(1);
  });

  it('adds a provider after checking the fields, and opens it', async () => {
    const api = fakeApi(routes({ 'POST /providers': ok({ providerId: PROVIDER_ID }) }));
    const { router } = renderApp('/providers');
    fireEvent.click(await screen.findByRole('button', { name: 'New provider' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Portal address'), {
      target: { value: 'http://portal.synthetic.invalid' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add provider' }));
    expect(
      await within(dialog).findByText('Write the provider’s name as it appears on the register.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Use the full address, starting with https://'),
    ).toBeInTheDocument();
    expect(api.callsTo('POST /providers')).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText('Name'), {
      target: { value: 'Synthetic Institute of Study' },
    });
    fireEvent.change(within(dialog).getByLabelText('Portal address'), {
      target: { value: 'https://portal.synthetic.invalid' },
    });
    await chooseDatePreset(within(dialog).getByLabelText('Agreement starts'), 'Today');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add provider' }));
    await waitFor(() => expect(api.callsTo('POST /providers')).toHaveLength(1));
    expect(api.callsTo('POST /providers')[0]?.body).toMatchObject({
      name: 'Synthetic Institute of Study',
      destinationCountry: 'AU',
      channel: 'direct',
      portalUrl: 'https://portal.synthetic.invalid',
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(DETAIL));
  });
});

describe('provider record', () => {
  it('shows the current registration check and its source', async () => {
    fakeApi(routes());
    renderApp(DETAIL);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Synthetic Institute of Study' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Applications can be started and submitted today/)).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: /register\.synthetic\.invalid/ })[0],
    ).toHaveAttribute('rel', 'noopener noreferrer');
    expect(await screen.findByRole('list', { name: 'Registration checks' })).toBeInTheDocument();
  });

  it('says what keeps applications closed, and how to open them', async () => {
    fakeApi(
      routes({
        [`GET ${DETAIL}`]: ok(
          providerOf({
            gates: ['registration_missing', 'agreement_not_in_force'],
            registration: null,
            currentCheck: null,
          }),
        ),
        [`GET ${DETAIL}/registration-checks`]: page([]),
      }),
    );
    renderApp(DETAIL);
    expect(
      await screen.findByText('No registration check is recorded for this provider.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('The agreement with this provider is not in force today.'),
    ).toBeInTheDocument();
    const heading = screen.getByRole('heading', { name: 'No registration check yet' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('records a registration check as read on the register', async () => {
    const api = fakeApi(
      routes({
        [`POST ${DETAIL}/registration-checks`]: ok({
          providerId: PROVIDER_ID,
          checkId: '00000000000000000000ac02',
          isCurrent: true,
        }),
      }),
    );
    renderApp(DETAIL);
    fireEvent.click(await screen.findByRole('button', { name: 'Record a registration check' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Register page you read'), {
      target: { value: 'https://register.synthetic.invalid/provider' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record check' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${DETAIL}/registration-checks`)[0]?.body).toMatchObject({
        status: 'registered',
        registrationCode: 'SYNTH-000',
        sourceUrl: 'https://register.synthetic.invalid/provider',
      }),
    );
    expect(await screen.findByText('Check recorded')).toBeInTheDocument();
  });

  it('asks for the code when the register says registered', async () => {
    const api = fakeApi(routes({ [`GET ${DETAIL}`]: ok(providerOf({ registration: null })) }));
    renderApp(DETAIL);
    fireEvent.click(await screen.findByRole('button', { name: 'Record a registration check' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record check' }));
    expect(
      await within(dialog).findByText(/Write the code as the register shows it/),
    ).toBeInTheDocument();
    expect(api.callsTo(`POST ${DETAIL}/registration-checks`)).toHaveLength(0);
  });

  it('archives a provider only after saying what it stops', async () => {
    const api = fakeApi(routes({ [`PATCH ${DETAIL}`]: ok({ providerId: PROVIDER_ID }) }));
    renderApp(DETAIL);
    openMenu(await screen.findByRole('button', { name: 'Manage Synthetic Institute of Study' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText(/Applications already under way are not changed/),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() =>
      expect(api.callsTo(`PATCH ${DETAIL}`)[0]?.body).toEqual({ archived: true }),
    );
  });

  it('hides the manager actions from a documentation officer', async () => {
    fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'documentation_officer' })) }));
    renderApp(DETAIL);
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Institute of Study' });
    expect(
      screen.queryByRole('button', { name: 'Record a registration check' }),
    ).not.toBeInTheDocument();
  });

  it('shows a not-found state for a provider of another organisation', async () => {
    fakeApi(routes({ [`GET ${DETAIL}`]: apiError('not_found') }));
    renderApp(DETAIL);
    const heading = await screen.findByRole('heading', { name: 'This provider is not available' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });
});
