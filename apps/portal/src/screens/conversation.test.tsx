import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, ok } from '@/test/fake-api';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import {
  meWithOldConsent,
  page,
  STUDENT_ID,
  staffMessage,
  studentMessage,
  syntheticExport,
  syntheticPrivacy,
} from '@/test/synthetic/portal';

const MESSAGE_SENT = { studentId: STUDENT_ID, messageId: 'f0000000000000000000000d' };

describe('help', () => {
  it('shows the conversation oldest first', async () => {
    signedIn({ 'GET /portal/messages': ok(page([staffMessage, studentMessage])) });
    renderApp('/help');
    await screen.findByText('Synthetic reply from the counsellor.');
    const thread = screen.getByRole('region', { name: 'Conversation with your consultancy' });
    const bodies = [...thread.querySelectorAll('li p:last-child')].map((node) => node.textContent);
    expect(bodies).toEqual([
      'Synthetic question from the student.',
      'Synthetic reply from the counsellor.',
    ]);
  });

  it('loads older messages on request', async () => {
    const api = signedIn({ 'GET /portal/messages': ok(page([staffMessage], 'cursor-1')) });
    renderApp('/help');
    fireEvent.click(await screen.findByRole('button', { name: 'Show older messages' }));
    await expect
      .poll(() => api.callsTo('GET /portal/messages').at(-1)?.search)
      .toContain('cursor=cursor-1');
  });

  it('sends a message and clears the box', async () => {
    const api = signedIn({
      'GET /portal/messages': ok(page([])),
      'POST /portal/messages': ok(MESSAGE_SENT),
    });
    renderApp('/help');
    expect(await screen.findByRole('heading', { name: 'No messages yet' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Message to your counsellor'), {
      target: { value: 'Synthetic question.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Message sent.')).toBeInTheDocument();
    expect(api.callsTo('POST /portal/messages')[0]?.body).toEqual({ body: 'Synthetic question.' });
    expect(screen.getByLabelText('Message to your counsellor')).toHaveValue('');
  });

  it('says calmly that messages are paused when the consultancy’s account is suspended', async () => {
    signedIn({
      'GET /portal/messages': ok(page([])),
      'POST /portal/messages': apiError('organisation_suspended'),
    });
    renderApp('/help');
    await screen.findByRole('heading', { name: 'No messages yet' });
    fireEvent.change(screen.getByLabelText('Message to your counsellor'), {
      target: { value: 'Synthetic question.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      await screen.findByText(
        'Uploads and messages to your consultancy are paused for now. Your saved documents are safe. Contact your counsellor directly.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/suspended/i)).not.toBeInTheDocument();
  });

  it('does not send an empty message', async () => {
    const api = signedIn({ 'GET /portal/messages': ok(page([])) });
    renderApp('/help');
    fireEvent.click(await screen.findByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Fill this in.')).toBeInTheDocument();
    expect(api.callsTo('POST /portal/messages')).toHaveLength(0);
  });

  it('asks before sending a complaint, then gives the reference', async () => {
    const api = signedIn({
      'GET /portal/messages': ok(page([])),
      'POST /portal/complaints': ok({ grievanceId: 'f0000000000000000000000e' }),
    });
    renderApp('/help');
    fireEvent.change(await screen.findByLabelText('What went wrong'), {
      target: { value: 'Synthetic complaint.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send complaint' }));
    expect(
      await screen.findByRole('alertdialog', { name: 'Send this complaint?' }),
    ).toBeInTheDocument();
    expect(api.callsTo('POST /portal/complaints')).toHaveLength(0);
    const buttons = screen.getAllByRole('button', { name: 'Send complaint' });
    const confirm = buttons.at(-1);
    if (!confirm) throw new Error('No confirm button');
    fireEvent.click(confirm);
    expect(
      await screen.findByText(/Your reference is f0000000000000000000000e/),
    ).toBeInTheDocument();
    expect(api.callsTo('POST /portal/complaints')[0]?.body).toEqual({
      summary: 'Synthetic complaint.',
    });
  });
});

const oldConsent = syntheticPrivacy.consent && {
  ...syntheticPrivacy.consent,
  noticeVersion: meWithOldConsent.consent.noticeVersion ?? '',
};

describe('privacy', () => {
  it('lists what is held and the consent', async () => {
    signedIn({ 'GET /portal/privacy': ok(syntheticPrivacy) });
    renderApp('/privacy');
    expect(await screen.findByText('Documents asked for')).toBeInTheDocument();
    expect(screen.getByText('Filled in')).toBeInTheDocument();
    expect(screen.getByText('WhatsApp conversations')).toBeInTheDocument();
    expect(screen.getByText('WhatsApp messages')).toBeInTheDocument();
    expect(screen.getByText(/to notice version synthetic-notice-2/)).toBeInTheDocument();
    expect(screen.getByText('AI reading of documents: not agreed.')).toBeInTheDocument();
    expect(screen.getByText('Synthetic correction details.')).toBeInTheDocument();
  });

  it('lists decided requests with the decision and the consultancy’s note', async () => {
    signedIn({ 'GET /portal/privacy': ok(syntheticPrivacy) });
    renderApp('/privacy');
    expect(await screen.findByRole('heading', { name: 'Decided requests' })).toBeInTheDocument();
    expect(screen.getByText(/^Deletion request: declined on /)).toBeInTheDocument();
    expect(
      screen.getByText(
        'Note from your consultancy: Synthetic note: these records are kept by law for now.',
      ),
    ).toBeInTheDocument();
  });

  it('changes only the AI reading choice after a confirmation', async () => {
    const api = signedIn({
      'GET /portal/privacy': ok(syntheticPrivacy),
      'POST /portal/consent/ai-reading': ok({
        studentId: STUDENT_ID,
        consentId: 'f0000000000000000000000c',
      }),
    });
    renderApp('/privacy');
    fireEvent.click(await screen.findByRole('button', { name: 'Change my AI reading choice' }));
    await screen.findByRole('alertdialog', {
      name: 'Agree to AI reading of your documents and messages?',
    });
    expect(api.callsTo('POST /portal/consent/ai-reading')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Agree to AI reading' }));
    expect(await screen.findByText('Your AI reading choice is saved.')).toBeInTheDocument();
    expect(api.callsTo('POST /portal/consent/ai-reading')[0]?.body).toEqual({
      aiReadingAccepted: true,
    });
  });

  it('says a guardian must consent when the API finds the student under 18', async () => {
    signedIn({
      'GET /portal/privacy': ok(syntheticPrivacy),
      'POST /portal/consent/ai-reading': apiError('invalid_input', [
        { path: 'body.givenBy', message: 'Synthetic' },
      ]),
    });
    renderApp('/privacy');
    fireEvent.click(await screen.findByRole('button', { name: 'Change my AI reading choice' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Agree to AI reading' }));
    expect(await screen.findByText(/recorded that you are under 18/)).toBeInTheDocument();
  });

  it('asks for consent to the new notice before an AI choice change', async () => {
    signedIn({
      'GET /portal/privacy': ok({ ...syntheticPrivacy, consent: oldConsent }),
      'GET /portal/me': ok(meWithOldConsent),
    });
    renderApp('/privacy');
    expect(
      await screen.findByText(/Give your consent to the new notice to change your AI reading/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Change my AI reading choice' }),
    ).not.toBeInTheDocument();
  });

  it('downloads the data as a JSON file with no personal detail in its name', async () => {
    const createObjectURL = vi.fn(() => 'blob:synthetic');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    signedIn({
      'GET /portal/privacy': ok(syntheticPrivacy),
      'GET /portal/privacy/export': ok(syntheticExport),
    });
    renderApp('/privacy');
    fireEvent.click(await screen.findByRole('button', { name: 'Download my data' }));
    expect(await screen.findByText('The file has been downloaded.')).toBeInTheDocument();
    const link: unknown = click.mock.instances[0];
    expect(link).toHaveProperty('download', 'student-portal-data-2026-12-08.json');
  });

  it('sends a correction request', async () => {
    const api = signedIn({
      'GET /portal/privacy': ok(syntheticPrivacy),
      'POST /portal/privacy/requests': ok({
        studentId: STUDENT_ID,
        dataRequestId: 'f0000000000000000000000f',
      }),
    });
    renderApp('/privacy');
    await chooseOption(await screen.findByLabelText('What you want'), 'Correct something');
    fireEvent.change(screen.getByLabelText('Details'), { target: { value: 'Synthetic fix.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText('Request sent.')).toBeInTheDocument();
    expect(api.callsTo('POST /portal/privacy/requests')[0]?.body).toEqual({
      kind: 'correction',
      details: 'Synthetic fix.',
    });
  });

  it('says when too many requests are waiting', async () => {
    signedIn({
      'GET /portal/privacy': ok(syntheticPrivacy),
      'POST /portal/privacy/requests': apiError('conflict'),
    });
    renderApp('/privacy');
    await chooseOption(await screen.findByLabelText('What you want'), 'Delete my information');
    fireEvent.change(screen.getByLabelText('Details'), { target: { value: 'Synthetic.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText(/You have several requests waiting/)).toBeInTheDocument();
  });

  it('withdraws consent only after a confirmation that says what stops', async () => {
    const api = signedIn({
      'GET /portal/privacy': ok(syntheticPrivacy),
      'POST /portal/consent/withdraw': ok({
        studentId: STUDENT_ID,
        consentId: 'f00000000000000000000009',
      }),
    });
    renderApp('/privacy');
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw consent' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Withdraw your consent?' });
    expect(dialog).toHaveTextContent('AI reading of your documents and messages stops');
    expect(dialog).toHaveTextContent(
      'If it has, tell your counsellor what you want to happen next',
    );
    expect(api.callsTo('POST /portal/consent/withdraw')).toHaveLength(0);
    const confirm = screen.getAllByRole('button', { name: 'Withdraw consent' }).at(-1);
    if (!confirm) throw new Error('No confirm button');
    fireEvent.click(confirm);
    expect(await screen.findByText('Consent withdrawn.')).toBeInTheDocument();
    expect(api.callsTo('POST /portal/consent/withdraw')).toHaveLength(1);
  });
});
