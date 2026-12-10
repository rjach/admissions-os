import { chooseOption, chooseSegment, pickFromCombobox } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeApi, ok, OWNER_SESSION } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  APPROVED_TEMPLATE,
  CLOSED_WINDOW,
  CONVERSATION,
  CONVERSATION_ID,
  CONVERSATION_PATH,
  CONVERSATION_ROW,
  DEFAULT_LIST,
  HELD_LIST,
  message,
  suggestion,
  SUGGESTION_ID,
} from '@/test/synthetic-inbox';
import { COUNSELLOR_ID, LOOKUPS, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const DETAIL = `GET ${CONVERSATION_PATH}`;
const SEND = `POST ${CONVERSATION_PATH}/messages`;
const TEMPLATES = `GET ${CONVERSATION_PATH}/templates`;
const ASSIGN = `POST ${CONVERSATION_PATH}/assign`;
const SUGGEST = `POST ${CONVERSATION_PATH}/suggestions`;
const SUGGESTION = `GET ${CONVERSATION_PATH}/suggestions/${SUGGESTION_ID}`;
const THREAD = `/inbox/${CONVERSATION_ID}`;

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [HELD_LIST]: page([]),
    [DEFAULT_LIST]: page([CONVERSATION_ROW]),
    [DETAIL]: ok(CONVERSATION),
    [`GET ${CONVERSATION_PATH}/messages`]: page([message()]),
    [`GET ${CONVERSATION_PATH}/notes`]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('sending a template', () => {
  it('fills the template’s values, shows what the contact sees, and sends it', async () => {
    const api = fakeApi(
      routes({
        [DETAIL]: ok({ ...CLOSED_WINDOW, templatesAllowed: true }),
        [TEMPLATES]: ok({ items: [APPROVED_TEMPLATE], templatesAllowed: true }),
        [SEND]: ok(message({ direction: 'outbound', type: 'template', deliveryState: 'queued' })),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Send a template' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Send a template' });
    await chooseOption(await within(dialog).findByLabelText('Template'), 'synthetic_follow_up');
    fireEvent.change(within(dialog).getByLabelText('First blank'), {
      target: { value: 'Synthetic' },
    });
    fireEvent.change(within(dialog).getByLabelText('Second blank'), {
      target: { value: 'Monday' },
    });
    expect(
      within(dialog).getByText('Hello Synthetic, your appointment is on Monday.'),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send template' }));
    await waitFor(() => expect(api.callsTo(SEND)).toHaveLength(1));
    expect(api.callsTo(SEND)[0]?.body).toEqual({
      kind: 'template',
      templateId: APPROVED_TEMPLATE.id,
      parameters: ['Synthetic', 'Monday'],
    });
  });

  it('asks for every value before sending', async () => {
    const api = fakeApi(
      routes({ [TEMPLATES]: ok({ items: [APPROVED_TEMPLATE], templatesAllowed: true }) }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Send a template' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Send a template' });
    await chooseOption(await within(dialog).findByLabelText('Template'), 'synthetic_follow_up');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send template' }));
    expect(within(dialog).getByLabelText('First blank')).toHaveAccessibleDescription(
      'Fill in this blank.',
    );
    expect(api.callsTo(SEND)).toHaveLength(0);
  });

  it('says when there are no approved templates, with a picture', async () => {
    fakeApi(
      routes({
        [TEMPLATES]: ok({
          items: [{ ...APPROVED_TEMPLATE, status: 'pending' }],
          templatesAllowed: true,
        }),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Send a template' }, FIRST_RENDER_WAIT),
    );
    const heading = await screen.findByRole('heading', { name: 'No approved templates' });
    expect(heading.closest('[role="status"]')?.querySelector('svg')).not.toBeNull();
  });
});

describe('assigning a conversation', () => {
  it('opens the menu with the keyboard and assigns to a colleague chosen by name', async () => {
    const api = fakeApi(
      routes({
        [DETAIL]: ok({ ...CONVERSATION, assignedTo: null }),
        [ASSIGN]: ok({ conversationId: CONVERSATION_ID }),
      }),
    );
    renderApp(THREAD);
    const trigger = await screen.findByRole(
      'button',
      { name: 'Manage this conversation' },
      FIRST_RENDER_WAIT,
    );
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Assign' }));
    const dialog = await screen.findByRole('dialog', { name: 'Assign conversation' });
    await pickFromCombobox(within(dialog).getByLabelText('Assigned to'), /Synthetic Counsellor/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.callsTo(ASSIGN)).toHaveLength(1));
    expect(api.callsTo(ASSIGN)[0]?.body).toEqual({ memberId: COUNSELLOR_ID });
  });
});

describe('AI suggestions', () => {
  it('puts the draft in the reply box without sending it', async () => {
    const api = fakeApi(
      routes({
        [SUGGEST]: ok({ suggestionId: SUGGESTION_ID, status: 'queued' }),
        [SUGGESTION]: ok(suggestion()),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Suggest a reply' }, FIRST_RENDER_WAIT),
    );
    const result = await screen.findByRole('region', { name: 'Suggested reply' });
    expect(within(result).getByText('Written by AI')).toBeInTheDocument();
    expect(
      within(result).getByText(/A person must check it before anything is sent/),
    ).toBeInTheDocument();
    fireEvent.click(await within(result).findByRole('button', { name: 'Use this draft' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Reply')).toHaveValue(
        'Synthetic draft: the July intake is open for applications.',
      ),
    );
    expect(api.callsTo(SUGGEST)[0]?.body).toEqual({ kind: 'reply' });
    expect(api.callsTo(SEND)).toHaveLength(0);
  });

  it('explains a declined request and the ignored instructions, with no draft to use', async () => {
    fakeApi(
      routes({
        [SUGGEST]: ok({ suggestionId: SUGGESTION_ID, status: 'queued' }),
        [SUGGESTION]: ok(
          suggestion({
            outcome: 'declined',
            text: null,
            declineReason: 'visa_strategy',
            instructionsFound: true,
          }),
        ),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Suggest a reply' }, FIRST_RENDER_WAIT),
    );
    const result = await screen.findByRole('region', { name: 'Suggested reply' });
    expect(
      await within(result).findByText(/asked what to say or submit to get a visa/),
    ).toBeInTheDocument();
    expect(within(result).getByText(/contained instructions addressed to software/)).toBeVisible();
    expect(within(result).queryByRole('button', { name: 'Use this draft' })).toBeNull();
  });

  it('explains a visa chances question and offers the referral as a draft', async () => {
    fakeApi(
      routes({
        [SUGGEST]: ok({ suggestionId: SUGGESTION_ID, status: 'queued' }),
        [SUGGESTION]: ok(
          suggestion({
            outcome: 'refer_to_documentation_officer',
            text: 'Our documentation officer will review your file.',
          }),
        ),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Suggest a reply' }, FIRST_RENDER_WAIT),
    );
    const result = await screen.findByRole('region', { name: 'Suggested reply' });
    expect(await within(result).findByText(/asked about their visa chances/)).toBeVisible();
    expect(within(result).getByRole('button', { name: 'Use this draft' })).toBeInTheDocument();
  });

  it('says plainly why suggestions are not offered', async () => {
    fakeApi(
      routes({
        [DETAIL]: ok({
          ...CONVERSATION,
          assistance: { available: false, blockedBy: 'consent_missing' },
        }),
      }),
    );
    renderApp(THREAD);
    expect(
      await screen.findByText(
        /The student has not agreed to AI reading of their messages under the current notice/,
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suggest a reply' })).not.toBeInTheDocument();
  });
});

describe('AI drafts and their sources', () => {
  it('records that an edited reply came from the draft', async () => {
    const api = fakeApi(
      routes({
        [SUGGEST]: ok({ suggestionId: SUGGESTION_ID, status: 'queued' }),
        [SUGGESTION]: ok(suggestion()),
        [SEND]: ok(message({ direction: 'outbound', deliveryState: 'queued' })),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Suggest a reply' }, FIRST_RENDER_WAIT),
    );
    const result = await screen.findByRole('region', { name: 'Suggested reply' });
    fireEvent.click(await within(result).findByRole('button', { name: 'Use this draft' }));
    const box = await screen.findByDisplayValue(/Synthetic draft/);
    fireEvent.change(box, { target: { value: 'Synthetic edited draft.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.callsTo(SEND)).toHaveLength(1));
    expect(api.callsTo(SEND)[0]?.body).toEqual({
      kind: 'text',
      text: 'Synthetic edited draft.',
      fromSuggestionId: SUGGESTION_ID,
    });
  });

  it('names the pack a draft used and says when it is not reviewed', async () => {
    fakeApi(
      routes({
        [SUGGEST]: ok({ suggestionId: SUGGESTION_ID, status: 'queued' }),
        [SUGGESTION]: ok(
          suggestion({
            packs: [{ id: 'np-au', version: '0.1.0', reviewStatus: 'draft', nextReviewOn: null }],
          }),
        ),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Suggest a reply' }, FIRST_RENDER_WAIT),
    );
    const result = await screen.findByRole('region', { name: 'Suggested reply' });
    expect(
      await within(result).findByText('Requirements from pack np-au 0.1.0, not reviewed'),
    ).toBeInTheDocument();
    expect(within(result).getByText(/so the draft names no documents/)).toBeInTheDocument();
  });

  it('explains a summary declined because the messages are document content', async () => {
    fakeApi(
      routes({
        [SUGGEST]: ok({ suggestionId: SUGGESTION_ID, status: 'queued' }),
        [SUGGESTION]: ok(
          suggestion({
            kind: 'summary',
            outcome: 'declined',
            text: null,
            declineReason: 'document_content',
          }),
        ),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(await screen.findByRole('button', { name: 'Summarise' }, FIRST_RENDER_WAIT));
    const result = await screen.findByRole('region', { name: 'Summary' });
    expect(
      await within(result).findByText(
        'These messages are document content. Documents are checked through the upload link, not summarised from chat.',
      ),
    ).toBeInTheDocument();
  });
});

describe('template wording', () => {
  it('warns about flagged wording without blocking the send, and names the language', async () => {
    const api = fakeApi(
      routes({
        [TEMPLATES]: ok({
          items: [{ ...APPROVED_TEMPLATE, wordingWarning: ['inducement'] }],
          templatesAllowed: true,
        }),
        [SEND]: ok(message({ direction: 'outbound', type: 'template', deliveryState: 'queued' })),
      }),
    );
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Send a template' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Send a template' });
    await chooseOption(await within(dialog).findByLabelText('Template'), 'synthetic_follow_up');
    expect(
      within(dialog).getByText(
        'This template contains wording regulators may treat as a promised outcome or an inducement. Check it before sending.',
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('An inducement, such as a gift or cashback'),
    ).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('First blank'), {
      target: { value: 'Synthetic' },
    });
    fireEvent.change(within(dialog).getByLabelText('Second blank'), {
      target: { value: 'Monday' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send template' }));
    await waitFor(() => expect(api.callsTo(SEND)).toHaveLength(1));
  });

  it('shows the template language as a name', async () => {
    fakeApi(routes({ [TEMPLATES]: ok({ items: [APPROVED_TEMPLATE], templatesAllowed: true }) }));
    renderApp(THREAD);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Send a template' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Send a template' });
    fireEvent.keyDown(await within(dialog).findByLabelText('Template'), { key: 'Enter' });
    const option = await screen.findByRole('option', { name: /synthetic_follow_up/ });
    expect(within(option).getByText('English')).toBeInTheDocument();
  });
});

describe('linking to an enquiry', () => {
  it('finds the enquiry by a server search and links it', async () => {
    const LINK = `POST ${CONVERSATION_PATH}/link`;
    const LEAD_ID = '00000000000000000000f601';
    const api = fakeApi(
      routes({
        'GET /leads': page([]),
        'POST /leads/search': page([
          {
            id: LEAD_ID,
            fullName: 'Synthetic Enquirer',
            phone: '+0000000000002',
            stage: 'contacted',
            source: 'whatsapp',
            branchId: '00000000000000000000b001',
            owner: null,
            lastContactAt: null,
            nextAction: null,
            nextActionDueAt: null,
            createdAt: '2026-12-08T08:00:00.000Z',
          },
        ]),
        [LINK]: ok({ conversationId: CONVERSATION_ID }),
      }),
    );
    renderApp(THREAD);
    const trigger = await screen.findByRole(
      'button',
      { name: 'Manage this conversation' },
      FIRST_RENDER_WAIT,
    );
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Change link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Link to a student or enquiry' });
    chooseSegment('Enquiry');
    await pickFromCombobox(
      within(dialog).getByLabelText('Enquiry'),
      /Synthetic Enquirer/,
      'Synthetic',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(api.callsTo(LINK)).toHaveLength(1));
    expect(api.callsTo(LINK)[0]?.body).toEqual({ kind: 'lead', leadId: LEAD_ID });
    expect(api.callsTo('POST /leads/search')[0]?.body).toEqual({ text: 'Synthetic', limit: 25 });
  });
});
