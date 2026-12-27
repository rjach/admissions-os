import { pickFromCombobox } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, NEVER, ownerSession, renderApp } from '@/test/render-app';
import { flag, ORG_ID, page } from '@/test/synthetic/fixtures';

const NO_KNOWN = { 'GET /admin/flags/known': { body: { items: [] } } };
const signedIn = { 'GET /admin/auth/session': { body: ownerSession }, ...NO_KNOWN };

function knownReading(state: {
  global: boolean | null;
  tenant: boolean | null;
  effective: boolean | null;
}) {
  return {
    'GET /admin/flags/known': { body: { items: [{ key: 'ai.document_reading', ...state }] } },
  };
}

describe('feature switches', () => {
  it('turns AI document reading on for everyone, with a reason', async () => {
    const { changes } = renderApp('/flags', {
      ...signedIn,
      ...knownReading({ global: null, tenant: null, effective: null }),
      'GET /admin/flags': { body: page([]) },
      'POST /admin/flags': { body: { flagId: flag.id, organisationId: null } },
    });
    expect(await screen.findByText('Off for everyone. No tenant can use it.')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('switch', { name: 'AI document reading for everyone: off. Change' }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    expect(
      dialog.getByRole('heading', { name: 'Turn on AI document reading' }),
    ).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Pilot starts' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => {
      expect(changes()[0]?.body).toEqual({
        key: 'ai.document_reading',
        enabled: true,
        reason: 'Pilot starts',
      });
    });
  });

  it('turns it on for one tenant only, naming that tenant in the change', async () => {
    const { changes } = renderApp(`/flags?organisationId=${ORG_ID}`, {
      ...signedIn,
      ...knownReading({ global: true, tenant: false, effective: false }),
      'GET /admin/flags': { body: page([]) },
      'POST /admin/flags': { body: { flagId: flag.id, organisationId: ORG_ID } },
    });
    expect(await screen.findByText('Off for this tenant.')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('switch', { name: 'AI document reading for this tenant: off. Change' }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Pilot tenant' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => {
      expect(changes()[0]?.body).toEqual({
        key: 'ai.document_reading',
        organisationId: ORG_ID,
        enabled: true,
        reason: 'Pilot tenant',
      });
    });
  });

  it('says a tenant switched on does not run while the switch for everyone is off', async () => {
    renderApp(`/flags?organisationId=${ORG_ID}`, {
      ...signedIn,
      ...knownReading({ global: false, tenant: true, effective: false }),
      'GET /admin/flags': { body: page([]) },
    });
    expect(
      await screen.findByText('On for this tenant, but off for everyone, so it does not run.'),
    ).toBeInTheDocument();
  });
});

describe('flags screen', () => {
  it('shows the loading state while flags load', async () => {
    renderApp('/flags', { ...signedIn, 'GET /admin/flags': NEVER });
    expect(await screen.findByLabelText('Loading flags')).toBeInTheDocument();
  });

  it('says a feature with no flag is off when there are none', async () => {
    renderApp('/flags', { ...signedIn, 'GET /admin/flags': { body: page([]) } });
    expect(await screen.findByRole('heading', { name: 'No flags yet' })).toBeInTheDocument();
  });

  it('shows the error state with the support reference', async () => {
    renderApp('/flags', { ...signedIn, 'GET /admin/flags': apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('asks for the tenant flags only when opened for one tenant', async () => {
    const { sent } = renderApp(`/flags?organisationId=${ORG_ID}`, {
      ...signedIn,
      'GET /admin/flags': { body: page([]) },
    });
    await screen.findByRole('heading', { name: 'No flags yet' });
    expect(sent.find((request) => request.path === '/admin/flags')?.search).toBe(
      `?organisationId=${ORG_ID}`,
    );
  });

  it('turns a kill switch off from its switch, with a reason', async () => {
    const { changes } = renderApp('/flags', {
      ...signedIn,
      'GET /admin/flags': { body: page([flag]) },
      'POST /admin/flags': { body: { flagId: flag.id, organisationId: null } },
    });
    fireEvent.click(
      await screen.findByRole('switch', { name: 'ai.document_extraction: on. Change' }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    expect(
      dialog.getByRole('heading', { name: 'Turn off ai.document_extraction' }),
    ).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Provider outage' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Turn off' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(changes()[0]?.body).toEqual({
      key: 'ai.document_extraction',
      enabled: false,
      reason: 'Provider outage',
    });
  });

  it('refuses a new flag with no key and no reason without calling the API', async () => {
    const { changes } = renderApp('/flags', {
      ...signedIn,
      'GET /admin/flags': { body: page([]) },
    });
    await screen.findByRole('heading', { name: 'No flags yet' });
    // The empty state repeats the header's button; either opens the same dialog.
    const [newFlag] = screen.getAllByRole('button', { name: 'New flag' });
    if (!newFlag) throw new Error('No New flag button');
    fireEvent.click(newFlag);
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Save flag' }));
    expect(await dialog.findByText('A key such as ai.document_extraction')).toBeInTheDocument();
    expect(dialog.getByText(/Write why/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('sets a new flag for everyone from a key picked in the list', async () => {
    const { changes } = renderApp('/flags', {
      ...signedIn,
      'GET /admin/flags': { body: page([flag]) },
      'POST /admin/flags': { body: { flagId: flag.id, organisationId: null } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'New flag' }));
    const dialog = within(await screen.findByRole('dialog'));
    await pickFromCombobox(dialog.getByRole('combobox', { name: 'Key' }), 'ai.document_extraction');
    fireEvent.click(dialog.getByRole('switch'));
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Provider is back' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save flag' }));
    await waitFor(() => {
      expect(changes()[0]?.body).toEqual({
        key: 'ai.document_extraction',
        enabled: true,
        reason: 'Provider is back',
      });
    });
  });
});
