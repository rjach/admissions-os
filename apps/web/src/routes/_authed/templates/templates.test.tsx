import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { illustrationIn, LOOKUPS, page, TEMPLATE_ID } from '@/test/synthetic-records';

const LIST_ITEM = {
  id: TEMPLATE_ID,
  kind: 'agreement',
  name: 'Synthetic agreement',
  language: 'en',
  currentVersion: 2,
  isDefault: true,
  archived: false,
  updatedAt: '2026-12-02T10:00:00.000Z',
};

const TEMPLATE = {
  ...LIST_ITEM,
  body: 'Synthetic agreement for {{student.full_name}}.',
  placeholders: ['student.full_name'],
  versionCreatedAt: '2026-12-02T10:00:00.000Z',
  versionCreatedBy: { id: 'm1', name: 'Synthetic Owner' },
};

const VERSIONS = page([
  {
    version: 2,
    placeholders: ['student.full_name'],
    createdAt: '2026-12-02T10:00:00.000Z',
    createdBy: null,
  },
  { version: 1, placeholders: [], createdAt: '2026-12-01T10:00:00.000Z', createdBy: null },
]);

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    'GET /templates': page([LIST_ITEM]),
    [`GET /templates/${TEMPLATE_ID}`]: ok(TEMPLATE),
    [`GET /templates/${TEMPLATE_ID}/versions`]: VERSIONS,
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

/** The empty state a heading sits in. */
function emptyState(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('templates', () => {
  it('lists templates with their kind, version and whether they are a starting template', async () => {
    fakeApi(routes());
    renderApp('/templates');
    const list = await screen.findByRole('list', { name: 'Templates' });
    expect(within(list).getByRole('link', { name: 'Synthetic agreement' })).toBeInTheDocument();
    expect(within(list).getByText('Starting template')).toBeInTheDocument();
    expect(within(list).getByText(/Version 2/)).toBeInTheDocument();
  });

  it('offers the owner the starting templates when there are none, and installs them after asking', async () => {
    const api = fakeApi(
      routes({ 'GET /templates': page([]), 'POST /templates/defaults': ok({ installed: 4 }) }),
    );
    renderApp('/templates');
    const heading = await screen.findByRole('heading', { name: 'No templates yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    fireEvent.click(
      within(emptyState(heading)).getByRole('button', {
        name: 'Install starting templates',
      }),
    );
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/not an official format/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Install templates' }));
    await waitFor(() => expect(api.callsTo('POST /templates/defaults')).toHaveLength(1));
    expect(await screen.findByText('4 starting templates installed')).toBeInTheDocument();
  });

  it('gives a counsellor the list without any way to change it', async () => {
    fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) }));
    renderApp('/templates');
    await screen.findByRole('list', { name: 'Templates' });
    expect(screen.queryByRole('button', { name: 'New template' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Install starting templates' }),
    ).not.toBeInTheDocument();
  });

  it('shows a template’s text as plain text, its placeholders and its versions', async () => {
    fakeApi(routes());
    renderApp(`/templates/${TEMPLATE_ID}`);
    expect(
      await screen.findByText('Synthetic agreement for {{student.full_name}}.'),
    ).toBeInTheDocument();
    expect(screen.getByText('The student’s full name')).toBeInTheDocument();
    const versions = await screen.findByRole('list', { name: 'Versions' });
    expect(within(versions).getAllByText(/^Version \d$/)).toHaveLength(2);
  });

  it('refuses a placeholder that does not exist before saving a new version', async () => {
    const api = fakeApi(routes());
    renderApp(`/templates/${TEMPLATE_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'New version' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Text'), {
      target: { value: 'Synthetic text with {{student.passport}}.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save new version' }));
    expect(
      await within(dialog).findByText(
        /Not a placeholder for this kind of template: \{\{student.passport\}\}/,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo(`POST /templates/${TEMPLATE_ID}/versions`)).toHaveLength(0);
  });

  it('saves edited text as the next version', async () => {
    const api = fakeApi(
      routes({
        [`POST /templates/${TEMPLATE_ID}/versions`]: ok({ templateId: TEMPLATE_ID, version: 3 }),
      }),
    );
    renderApp(`/templates/${TEMPLATE_ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'New version' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Text'), {
      target: { value: 'Synthetic agreement, edited, for {{student.full_name}}.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save new version' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /templates/${TEMPLATE_ID}/versions`)[0]?.body).toEqual({
        body: 'Synthetic agreement, edited, for {{student.full_name}}.',
      }),
    );
    expect(await screen.findByText('Version 3 saved')).toBeInTheDocument();
  });

  it('shows a not-found state for a template of another organisation', async () => {
    fakeApi(routes({ [`GET /templates/${TEMPLATE_ID}`]: apiError('not_found') }));
    renderApp(`/templates/${TEMPLATE_ID}`);
    const heading = await screen.findByRole('heading', { name: 'This template is not available' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });
});
