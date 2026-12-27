import { type Member } from '@aos/shared';
import { chooseOption, openMenu, pickFromCombobox } from '@aos/ui/test';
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
  BRANCH_ID,
  BRANCHES,
  DIRECTORY,
  OFFICER_ID,
  OTHER_BRANCH_ID,
} from '@/test/synthetic-records';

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
async function manage(
  name: string,
  item: 'Change role' | 'Change branches' | 'Reassign work' | 'Deactivate',
) {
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
  it('shows the loading state while the team loads', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /members': 'never' });
    renderApp('/settings/team');
    expect(
      await screen.findByLabelText('Loading the team', undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it('lists members with their role and status', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /members': page([OWNER, COUNSELLOR]) });
    renderApp('/settings/team');
    expect(await screen.findByText('Synthetic Counsellor')).toBeInTheDocument();
    expect(rowOf('Synthetic Counsellor')).toHaveTextContent('Counsellor · Invited');
    expect(rowOf('Synthetic Owner')).toHaveTextContent('Owner · Active');
  });

  it('offers no changes to the owner or to oneself', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER, COUNSELLOR, FORMER]),
    });
    renderApp('/settings/team');
    await screen.findByText('Synthetic Counsellor');
    expect(within(rowOf('Synthetic Owner')).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(rowOf('Synthetic Counsellor')).getByRole('button', {
        name: 'Manage Synthetic Counsellor',
      }),
    ).toBeInTheDocument();
  });

  it('offers a deactivated member only the move of their work', async () => {
    // Workflow step 13: a leaver's students are reassigned, even after their access ended.
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': page([OWNER, FORMER]),
    });
    renderApp('/settings/team');
    openMenu(await screen.findByRole('button', { name: 'Manage Synthetic Former' }));
    expect(await screen.findByRole('menuitem', { name: 'Reassign work' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Change role' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Deactivate' })).not.toBeInTheDocument();
  });

  it('opens from the old team address', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /members': page([OWNER]) });
    const { router } = renderApp('/team');
    expect(await screen.findByRole('heading', { name: 'Team' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/team');
  });

  it('shows the list but no invite or changes to a branch manager', async () => {
    fakeApi({
      'GET /auth/session': ok(sessionAs({ role: 'branch_manager' })),
      'GET /members': page([OWNER, COUNSELLOR]),
    });
    renderApp('/settings/team');
    await screen.findByText('Synthetic Counsellor');
    expect(screen.queryByRole('button', { name: 'Invite a member' })).not.toBeInTheDocument();
    expect(within(rowOf('Synthetic Counsellor')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the no-access state to a role that cannot see the team', async () => {
    const api = fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) });
    renderApp('/settings/team');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /members')).toHaveLength(0);
  });

  it('shows the empty state with its picture when there are no members', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /members': page([]) });
    renderApp('/settings/team');
    expect(await screen.findByRole('heading', { name: 'No team members yet' })).toBeInTheDocument();
    expect(screen.getByRole('status').querySelector('svg')).not.toBeNull();
  });

  it('shows the error state with a retry, never the raw message', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /members': apiError('internal'),
    });
    renderApp('/settings/team');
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
    renderApp('/settings/team');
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
    renderApp('/settings/team');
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
    renderApp('/settings/team');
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
    renderApp('/settings/team');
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
    renderApp('/settings/team');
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
    renderApp('/settings/team');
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
    renderApp('/settings/team');
    await manage('Synthetic Counsellor', 'Deactivate');
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Could not deactivate this member.',
    );
  });
});

describe('branches and work on the team screen', () => {
  const WITH_LOOKUPS = {
    'GET /auth/session': ok(OWNER_SESSION),
    'GET /branches?limit=100': ok(BRANCHES),
    'GET /members/directory?limit=100': ok(DIRECTORY),
  };

  it('names the branches each member works in', async () => {
    fakeApi({
      ...WITH_LOOKUPS,
      'GET /members': page([OWNER, { ...COUNSELLOR, branchIds: [BRANCH_ID] }]),
    });
    renderApp('/settings/team');
    await waitFor(() =>
      expect(rowOf('Synthetic Counsellor')).toHaveTextContent('Synthetic Town Office'),
    );
  });

  it('invites a member into the branches chosen', async () => {
    const api = fakeApi({
      ...WITH_LOOKUPS,
      'GET /members': page([OWNER]),
      'POST /members/invite': ok({
        memberId: 'm-new',
        inviteUrl: 'http://localhost/accept-invite#token=synthetic',
      }),
    });
    renderApp('/settings/team');
    fireEvent.click(await screen.findByRole('button', { name: 'Invite a member' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Full name'), {
      target: { value: 'Synthetic Counsellor' },
    });
    fireEvent.change(within(dialog).getByLabelText('Email'), {
      target: { value: 'counsellor@synthetic.invalid' },
    });
    fireEvent.click(
      await within(dialog).findByRole('checkbox', { name: 'Synthetic Valley Office' }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create invite link' }));
    await waitFor(() => expect(api.callsTo('POST /members/invite')).toHaveLength(1));
    expect(api.callsTo('POST /members/invite')[0]?.body).toMatchObject({
      branchIds: [OTHER_BRANCH_ID],
    });
  });

  it('changes the branches a member works in', async () => {
    const api = fakeApi({
      ...WITH_LOOKUPS,
      'GET /members': page([OWNER, { ...COUNSELLOR, branchIds: [BRANCH_ID] }]),
      'POST /members/m-counsellor/branches': ok({ memberId: 'm-counsellor' }),
    });
    renderApp('/settings/team');
    await manage('Synthetic Counsellor', 'Change branches');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      await within(dialog).findByRole('checkbox', { name: 'Synthetic Valley Office' }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save branches' }));
    await waitFor(() => expect(api.callsTo('POST /members/m-counsellor/branches')).toHaveLength(1));
    expect(api.callsTo('POST /members/m-counsellor/branches')[0]?.body).toEqual({
      branchIds: [BRANCH_ID, OTHER_BRANCH_ID],
    });
  });

  it('moves a member’s work to a colleague picked by name', async () => {
    const api = fakeApi({
      ...WITH_LOOKUPS,
      'GET /members': page([OWNER, COUNSELLOR]),
      'POST /members/m-counsellor/reassign': ok({
        memberId: 'm-counsellor',
        students: 2,
        leads: 1,
        tasks: 0,
        conversations: 0,
      }),
    });
    renderApp('/settings/team');
    await manage('Synthetic Counsellor', 'Reassign work');
    const dialog = await screen.findByRole('dialog');
    await pickFromCombobox(within(dialog).getByLabelText('Give the work to'), /Synthetic Officer/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move work' }));
    await waitFor(() => expect(api.callsTo('POST /members/m-counsellor/reassign')).toHaveLength(1));
    expect(api.callsTo('POST /members/m-counsellor/reassign')[0]?.body).toEqual({
      toMemberId: OFFICER_ID,
    });
  });

  it('moves the work before deactivating, and stops if the move is refused', async () => {
    const api = fakeApi({
      ...WITH_LOOKUPS,
      'GET /members': page([OWNER, COUNSELLOR]),
      'POST /members/m-counsellor/reassign': apiError('conflict'),
    });
    renderApp('/settings/team');
    await manage('Synthetic Counsellor', 'Deactivate');
    const dialog = await screen.findByRole('alertdialog');
    await pickFromCombobox(
      within(dialog).getByLabelText('Give their work to'),
      /Synthetic Officer/,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Synthetic Counsellor is still active.',
    );
    expect(api.callsTo('POST /members/m-counsellor/deactivate')).toHaveLength(0);
  });
});
