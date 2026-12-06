import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  AGREEMENT_ID,
  DOCUMENT_ID,
  illustrationIn,
  LOOKUPS,
  page,
  STUDENT,
  STUDENT_ID,
  SYNTHETIC_VERSION,
  TEMPLATE_ID,
} from '@/test/synthetic-records';

const STUDENT_PATH = `/students/${STUDENT_ID}`;
const PATH = `${STUDENT_PATH}/agreement`;
const AGREEMENTS = `GET ${STUDENT_PATH}/agreements`;

const DRAFT = {
  id: AGREEMENT_ID,
  status: 'draft',
  templateId: TEMPLATE_ID,
  templateVersion: 1,
  generatedAt: '2026-12-02T10:00:00.000Z',
  generatedBy: { id: 'm1', name: 'Synthetic Counsellor' },
  sentAt: null,
  sentChannel: null,
  signedAt: null,
  signatureMethod: null,
};

const DETAIL = {
  ...DRAFT,
  renderedText: 'SYNTHETIC SERVICE AGREEMENT for Synthetic Student.',
  renderedSha256: 'synthetic-sha',
  signedDocument: null,
};

const AGREEMENT_TEMPLATE = {
  id: TEMPLATE_ID,
  kind: 'agreement',
  name: 'Synthetic agreement',
  language: 'en',
  currentVersion: 1,
  isDefault: true,
  archived: false,
  updatedAt: '2026-12-01T10:00:00.000Z',
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STUDENT_PATH}`]: ok(STUDENT),
    [AGREEMENTS]: page([DRAFT]),
    [`GET ${STUDENT_PATH}/agreements/${AGREEMENT_ID}`]: ok(DETAIL),
    'GET /templates?kind=agreement': page([AGREEMENT_TEMPLATE]),
    [`GET /templates/${TEMPLATE_ID}`]: ok({
      ...AGREEMENT_TEMPLATE,
      body: '{{agreement.services}}',
      placeholders: ['agreement.services'],
      versionCreatedAt: '2026-12-01T10:00:00.000Z',
      versionCreatedBy: null,
    }),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('service agreement', () => {
  it('says there is no agreement yet, with a picture and the way to generate one', async () => {
    fakeApi(routes({ [AGREEMENTS]: page([]) }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'No service agreement yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Generate the agreement' })).toBeInTheDocument();
  });

  it('generates from a template, asking only for the parts it uses', async () => {
    const api = fakeApi(
      routes({
        [AGREEMENTS]: page([]),
        [`POST ${STUDENT_PATH}/agreements`]: ok({
          studentId: STUDENT_ID,
          agreementId: AGREEMENT_ID,
        }),
      }),
    );
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Generate the agreement' }));
    const dialog = await screen.findByRole('dialog');
    await chooseOption(await within(dialog).findByLabelText('Template'), /Synthetic agreement/);
    const services = await within(dialog).findByLabelText('Services for this student');
    expect(within(dialog).queryByLabelText('Fees for this student')).not.toBeInTheDocument();
    fireEvent.change(services, { target: { value: 'Synthetic services.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Generate agreement' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${STUDENT_PATH}/agreements`)[0]?.body).toEqual({
        templateId: TEMPLATE_ID,
        services: 'Synthetic services.',
      }),
    );
  });

  it('names the student details that must be recorded before generating', async () => {
    fakeApi(
      routes({
        [AGREEMENTS]: page([]),
        [`POST ${STUDENT_PATH}/agreements`]: apiError('invalid_input', [
          { path: 'placeholder.student.phone', message: 'Not recorded' },
        ]),
      }),
    );
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Generate the agreement' }));
    const dialog = await screen.findByRole('dialog');
    await chooseOption(await within(dialog).findByLabelText('Template'), /Synthetic agreement/);
    fireEvent.change(await within(dialog).findByLabelText('Services for this student'), {
      target: { value: 'Synthetic services.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Generate agreement' }));
    expect(
      await within(dialog).findByText(/not recorded yet: the student’s phone/),
    ).toBeInTheDocument();
  });

  it('shows the agreement text as plain text and its steps in words', async () => {
    fakeApi(routes());
    renderApp(PATH);
    expect(
      await screen.findByText('SYNTHETIC SERVICE AGREEMENT for Synthetic Student.'),
    ).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'Agreement steps' });
    expect(within(steps).getByText('Given to the student')).toBeInTheDocument();
    expect(within(steps).getByText('Not recorded')).toBeInTheDocument();
  });

  it('records how the student received it, sending nothing itself', async () => {
    const api = fakeApi(
      routes({
        [`POST ${STUDENT_PATH}/agreements/${AGREEMENT_ID}/sent`]: ok({
          studentId: STUDENT_ID,
          agreementId: AGREEMENT_ID,
        }),
      }),
    );
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Record that the student has it' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'WhatsApp' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record handover' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${STUDENT_PATH}/agreements/${AGREEMENT_ID}/sent`)[0]?.body).toEqual({
        channel: 'whatsapp',
      }),
    );
  });

  it('shows a signed agreement with its signed copy and no further changes', async () => {
    const signed = {
      ...DRAFT,
      status: 'signed',
      signedAt: '2026-12-03T10:00:00.000Z',
      signatureMethod: 'signed_copy_upload',
    };
    fakeApi(
      routes({
        [AGREEMENTS]: page([signed]),
        [`GET ${STUDENT_PATH}/agreements/${AGREEMENT_ID}`]: ok({
          ...DETAIL,
          ...signed,
          signedDocument: { ...SYNTHETIC_VERSION, id: DOCUMENT_ID },
        }),
      }),
    );
    renderApp(PATH);
    expect(await screen.findByRole('button', { name: 'Open the signed copy' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Upload the signed copy' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate a new one' })).not.toBeInTheDocument();
  });

  it('shows the no-access state to finance', async () => {
    fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'finance' })) }));
    renderApp(PATH);
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });
});
