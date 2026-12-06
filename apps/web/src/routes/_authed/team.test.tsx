import { type Member } from '@aos/shared';
import { chooseOption, openMenu } from '@aos/ui/test';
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

const OWNER: Member = {
  id: 'm-owner',
  name: 'Synthetic Owner',
  email: 'owner@synthetic.invalid',
  role: 'owner',
  status: 'active',
  branchIds: [],
};
const COUNSELLOR: Member = {
  id: 'm-counsellor',
  name: 'Synthetic Counsellor',
  email: 'counsellor@synthetic.invalid',
  role: 'counsellor',
  status: 'invited',
  branchIds: [],
};
const FORMER: Member = {
  id: 'm-former',
  name: 'Synthetic Former',
  email: 'former@synthetic.invalid',
  role: 'finance',
  status: 'deactivated',
  branchIds: [],
};

const page = (items: Member[], nextCursor: string | null = null) => ok({ items, nextCursor });

/** Opens a member's row menu and chooses one of its items. */
async function manage(name: string, item: 'Change role' | 'Deactivate') {
  openMenu(await screen.findByRole('button', { name: `Manage ${name}` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

function rowOf(name: string): HTMLElement {
  // The sidebar names the signed-in person too, so look only in the page itself.
  const row = within(screen.getByRole('main')).getByText(name).closest('li');
  if (!row) throw new Error(`No row for ${name}`);
  return row;
}

describe('team screen', () => {
  it('shows a skeleton while the team loads', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /members': 'never' });
    renderApp('/team');
    expect(
      await screen.findByLabelText('Loading the team', undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it('lists members with their role and status', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /members': page([OWNER, COUNSELLOR]) });
    renderApp('/team');
    expect(await screen.findByText('Synthetic Counsellor')).toBeInTheDocument();
    expect(rowOf('Synthetic Counsellor')).toHaveTextContent('Counsellor · Invited');
    expect(rowOf('Synthetic Owner')).toHaveTextContent('Owner · Active');
  });

  it('offers no changes to the owner, to oneself or to a deactivated member', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER, COUNSELLOR, FORMER]),
    });
    renderApp('/team');
    await screen.findByText('Synthetic Counsellor');
    expect(within(rowOf('Synthetic Owner')).queryByRole('button')).not.toBeInTheDocument();
    expect(within(rowOf('Synthetic Former')).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(rowOf('Synthetic Counsellor')).getByRole('button', {
        name: 'Manage Synthetic Counsellor',
      }),
    ).toBeInTheDocument();
  });

  it('shows the list but no invite or changes to a branch manager', async () => {
    fakeApi({
      'GET /auth/session': ok(sessionAs({ role: 'branch_manager' })),
      'GET /members': page([OWNER, COUNSELLOR]),
    });
    renderApp('/team');
    await screen.findByText('Synthetic Counsellor');
    expect(screen.queryByRole('button', { name: 'Invite a member' })).not.toBeInTheDocument();
    expect(within(rowOf('Synthetic Counsellor')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the no-access state to a role that cannot see the team', async () => {
    const api = fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) });
    renderApp('/team');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /members')).toHaveLength(0);
  });

  it('shows the empty state with its picture when there are no members', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /members': page([]) });
    renderApp('/team');
    expect(await screen.findByRole('heading', { name: 'No team members yet' })).toBeInTheDocument();
    expect(screen.getByRole('status').querySelector('svg')).not.toBeNull();
  });

  it('shows the error state with a retry, never the raw message', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': apiError('internal'),
    });
    renderApp('/team');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();

    api.answer('GET /members', page([OWNER]));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('owner@synthetic.invalid')).toBeInTheDocument();
  });

  it('loads the next page with the cursor', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER], 'm-owner'),
      'GET /members?cursor=m-owner': page([COUNSELLOR]),
    });
    renderApp('/team');
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('Synthetic Counsellor')).toBeInTheDocument();
    expect(api.callsTo('GET /members?cursor=m-owner')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });
});

describe('inviting a member', () => {
  it('shows the invite link once, with a copy button and a note', async () => {
    const inviteUrl = 'http://localhost:8080/accept-invite#token=synthetic-invite-token';
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER]),
      'POST /members/invite': ok({ memberId: 'm-new', inviteUrl }),
    });
    renderApp('/team');
    fireEvent.click(await screen.findByRole('button', { name: 'Invite a member' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Full name'), {
      target: { value: 'Synthetic Counsellor' },
    });
    fireEvent.change(within(dialog).getByLabelText('Email'), {
      target: { value: 'counsellor@synthetic.invalid' },
    });
    await chooseOption(within(dialog).getByLabelText('Role'), /^Documentation officer/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create invite link' }));

    expect(await screen.findByText(inviteUrl)).toBeInTheDocument();
    expect(screen.getByText(/Shown once/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    expect(api.callsTo('POST /members/invite')[0]?.body).toEqual({
      name: 'Synthetic Counsellor',
      email: 'counsellor@synthetic.invalid',
      role: 'documentation_officer',
      branchIds: [],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Invite a member' }));
    expect(await screen.findByLabelText('Full name')).toHaveValue('');
    expect(screen.queryByText(inviteUrl)).not.toBeInTheDocument();
  });

  it('ties field errors to the fields and sends nothing', async () => {
    const api = fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /members': page([OWNER]) });
    renderApp('/team');
    fireEvent.click(await screen.findByRole('button', { name: 'Invite a member' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create invite link' }));
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      'Enter a valid email address.',
    );
    expect(api.callsTo('POST /members/invite')).toHaveLength(0);
  });

  it('says when the person is already a member', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER]),
      'POST /members/invite': apiError('conflict'),
    });
    renderApp('/team');
    fireEvent.click(await screen.findByRole('button', { name: 'Invite a member' }));
    fireEvent.change(await screen.findByLabelText('Full name'), {
      target: { value: 'Synthetic Owner' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'owner@synthetic.invalid' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create invite link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This person is already an active member of your organisation.',
    );
  });
});

describe('changing a member', () => {
  it('changes a role and refreshes the list', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER, COUNSELLOR]),
      'POST /members/m-counsellor/role': ok({ memberId: 'm-counsellor' }),
    });
    renderApp('/team');
    await manage('Synthetic Counsellor', 'Change role');
    const dialog = await screen.findByRole('dialog');
    await chooseOption(within(dialog).getByLabelText('Role'), /^Finance/);
    api.answer('GET /members', page([OWNER, { ...COUNSELLOR, role: 'finance' }]));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save role' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => {
      expect(rowOf('Synthetic Counsellor')).toHaveTextContent('Finance · Invited');
    });
    expect(rowOf('Synthetic Counsellor')).toHaveTextContent('Finance · Invited');
    expect(api.callsTo('POST /members/m-counsellor/role')[0]?.body).toEqual({ role: 'finance' });
  });

  it('deactivates only after confirmation, sending an empty JSON object', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER, COUNSELLOR]),
      'POST /members/m-counsellor/deactivate': ok({ memberId: 'm-counsellor' }),
    });
    renderApp('/team');
    await manage('Synthetic Counsellor', 'Deactivate');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('They are signed out at once');
    expect(api.callsTo('POST /members/m-counsellor/deactivate')).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(api.callsTo('POST /members/m-counsellor/deactivate')[0]?.body).toEqual({});
  });

  it('keeps the confirmation open and says so when deactivation fails', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER, COUNSELLOR]),
      'POST /members/m-counsellor/deactivate': apiError('internal'),
    });
    renderApp('/team');
    await manage('Synthetic Counsellor', 'Deactivate');
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Could not deactivate this member.',
    );
  });
});
