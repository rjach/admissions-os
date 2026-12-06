import { chooseOption, openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  illustrationIn,
  LEAD,
  LEAD_ID,
  LOOKUPS,
  page,
  STUDENT,
  STUDENT_ID,
} from '@/test/synthetic-records';

const LEAD_PATH = `/leads/${LEAD_ID}`;
const NOTE = {
  id: '00000000000000000000f001',
  kind: 'contact',
  text: 'Synthetic note: asked about February.',
  author: { id: '00000000000000000000c001', name: 'Synthetic Counsellor' },
  createdAt: '2026-12-01T10:00:00.000Z',
};

function leadRoutes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${LEAD_PATH}`]: ok(LEAD),
    [`GET ${LEAD_PATH}/notes`]: page([NOTE]),
    [`GET /tasks?leadId=${LEAD_ID}&state=open`]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('lead record', () => {
  it('shows the enquiry with its details, notes and stage', async () => {
    fakeApi(leadRoutes());
    renderApp(LEAD_PATH);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Synthetic Enquirer' }),
    ).toBeInTheDocument();
    expect(screen.getByText('enquirer@synthetic.invalid')).toBeInTheDocument();
    expect(screen.getByText('February 2027')).toBeInTheDocument();
    expect(await screen.findByText(NOTE.text)).toBeInTheDocument();
  });

  it('shows a not-found state for an enquiry outside the person’s scope', async () => {
    fakeApi(leadRoutes({ [`GET ${LEAD_PATH}`]: apiError('not_found') }));
    renderApp(LEAD_PATH);
    const heading = await screen.findByRole('heading', { name: 'This enquiry is not available' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Back to leads' })).toBeInTheDocument();
  });

  it('offers only the stages the API allows, and moves the lead', async () => {
    const api = fakeApi(leadRoutes({ [`POST ${LEAD_PATH}/stage`]: ok({ leadId: LEAD_ID }) }));
    renderApp(LEAD_PATH);
    openMenu(await screen.findByRole('button', { name: 'Move to' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['Contacted', 'Qualified', 'Lost']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Contacted' }));
    await waitFor(() => expect(api.callsTo(`POST ${LEAD_PATH}/stage`)).toHaveLength(1));
    expect(api.callsTo(`POST ${LEAD_PATH}/stage`)[0]?.body).toEqual({ stage: 'contacted' });
  });

  it('records a contact with how and what was said', async () => {
    const api = fakeApi(leadRoutes({ [`POST ${LEAD_PATH}/contacts`]: ok({ leadId: LEAD_ID }) }));
    renderApp(LEAD_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Record contact' }));
    const dialog = await screen.findByRole('dialog');
    await chooseOption(within(dialog).getByLabelText('How'), 'WhatsApp');
    fireEvent.change(within(dialog).getByLabelText('What was said'), {
      target: { value: 'Synthetic summary of a call.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record contact' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.callsTo(`POST ${LEAD_PATH}/contacts`)[0]?.body).toEqual({
      channel: 'whatsapp',
      summary: 'Synthetic summary of a call.',
    });
  });

  it('asks for a date when a next action is given', async () => {
    const api = fakeApi(leadRoutes());
    renderApp(LEAD_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Record contact' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Next action'), {
      target: { value: 'Call again' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record contact' }));
    expect(within(dialog).getByLabelText('Follow up on')).toHaveAccessibleDescription(
      'Choose when to follow up.',
    );
    expect(api.callsTo(`POST ${LEAD_PATH}/contacts`)).toHaveLength(0);
  });

  it('converts to a student after confirming, then opens the student', async () => {
    const api = fakeApi(
      leadRoutes({
        [`POST ${LEAD_PATH}/convert`]: ok({ leadId: LEAD_ID, studentId: STUDENT_ID }),
        [`GET /students/${STUDENT_ID}`]: ok(STUDENT),
        [`GET /tasks?studentId=${STUDENT_ID}&state=open`]: page([]),
      }),
    );
    const { router } = renderApp(LEAD_PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Convert to student' }));
    const confirmation = await screen.findByRole('alertdialog');
    expect(api.callsTo(`POST ${LEAD_PATH}/convert`)).toHaveLength(0);
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Convert to student' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Synthetic Student' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/students/${STUDENT_ID}`);
    expect(api.callsTo(`POST ${LEAD_PATH}/convert`)[0]?.body).toEqual({});
  });

  it('offers a front desk neither conversion nor a change of owner', async () => {
    fakeApi({ ...leadRoutes(), 'GET /auth/session': ok(sessionAs({ role: 'front_desk' })) });
    renderApp(LEAD_PATH);
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Enquirer' });
    expect(screen.queryByRole('button', { name: 'Convert to student' })).not.toBeInTheDocument();
    openMenu(screen.getByRole('button', { name: 'Manage Synthetic Enquirer' }));
    expect(await screen.findByRole('menuitem', { name: 'Edit details' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Change owner' })).not.toBeInTheDocument();
  });
});
