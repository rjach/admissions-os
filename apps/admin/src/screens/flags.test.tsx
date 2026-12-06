import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, NEVER, ownerSession, renderApp } from '@/test/render-app';
import { flag, ORG_ID, page } from '@/test/synthetic/fixtures';

const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };
const change = (label: string, value: string) => {
  fireEvent.change(
    within(screen.getByRole('region', { name: 'Set a flag' })).getByLabelText(label),
    {
      target: { value },
    },
  );
};

describe('flags screen', () => {
  it('shows a skeleton while flags load', async () => {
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

  it('turns a kill switch off through the form with a reason', async () => {
    const { changes } = renderApp('/flags', {
      ...signedIn,
      'GET /admin/flags': { body: page([flag]) },
      'POST /admin/flags': { body: { flagId: flag.id, organisationId: null } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
    const form = within(screen.getByRole('region', { name: 'Set a flag' }));
    expect(form.getByLabelText('Key')).toHaveValue('ai.document_extraction');
    expect(form.getByLabelText('State')).toHaveValue('off');
    change('Reason', 'Provider outage');
    fireEvent.click(form.getByRole('button', { name: 'Save flag' }));
    expect(await form.findByRole('status')).toBeInTheDocument();
    expect(changes()[0]?.body).toEqual({
      key: 'ai.document_extraction',
      enabled: false,
      reason: 'Provider outage',
    });
  });

  it('refuses a malformed key and a missing reason without calling the API', async () => {
    const { changes } = renderApp('/flags', {
      ...signedIn,
      'GET /admin/flags': { body: page([]) },
    });
    await screen.findByRole('heading', { name: 'No flags yet' });
    change('Key', 'Not A Key');
    fireEvent.click(screen.getByRole('button', { name: 'Save flag' }));
    expect(await screen.findByText('A key such as ai.document_extraction')).toBeInTheDocument();
    expect(screen.getByText(/Write why/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });
});
