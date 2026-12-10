import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';

const SETTINGS = {
  id: 'org-a',
  name: 'Synthetic Consultancy',
  legalName: null,
  licenceNumber: null,
  vatNumber: null,
  paymentInstructions: null,
};

describe('organisation settings', () => {
  it('lets the owner set the legal name and licence number', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /organisation': ok(SETTINGS),
      'PUT /organisation': ok({ organisationId: 'org-a' }),
    });
    renderApp('/settings/organisation');
    fireEvent.change(await screen.findByLabelText('Legal name'), {
      target: { value: 'Synthetic Consultancy Private Limited' },
    });
    fireEvent.change(screen.getByLabelText('Licence number'), {
      target: { value: 'SYNTHETIC-LICENCE-000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.callsTo('PUT /organisation')).toHaveLength(1));
    expect(api.callsTo('PUT /organisation')[0]?.body).toEqual({
      legalName: 'Synthetic Consultancy Private Limited',
      licenceNumber: 'SYNTHETIC-LICENCE-000',
    });
  });

  it('asks for both fields before saving', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /organisation': ok(SETTINGS),
    });
    renderApp('/settings/organisation');
    fireEvent.change(await screen.findByLabelText('Legal name'), {
      target: { value: 'Synthetic' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByLabelText('Licence number')).toHaveAccessibleDescription(
      'Enter the licence number from your regulator.',
    );
    expect(api.callsTo('PUT /organisation')).toHaveLength(0);
  });

  it('saves a VAT number and says when VAT is added', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /organisation': ok({
        ...SETTINGS,
        legalName: 'Synthetic Consultancy Private Limited',
        licenceNumber: 'SYNTHETIC-LICENCE-000',
      }),
      'PUT /organisation': ok({ organisationId: 'org-a' }),
    });
    renderApp('/settings/organisation');
    const field = await screen.findByLabelText('VAT number (PAN)');
    expect(field).toHaveAccessibleDescription(
      /VAT is added to invoices only when a VAT number is set/,
    );
    fireEvent.change(field, { target: { value: 'SYNTHETIC-PAN-000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.callsTo('PUT /organisation')[0]?.body).toEqual({
        legalName: 'Synthetic Consultancy Private Limited',
        licenceNumber: 'SYNTHETIC-LICENCE-000',
        vatNumber: 'SYNTHETIC-PAN-000',
      }),
    );
  });

  it('clears the VAT number with null when the field is emptied', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /organisation': ok({
        ...SETTINGS,
        legalName: 'Synthetic Consultancy Private Limited',
        licenceNumber: 'SYNTHETIC-LICENCE-000',
        vatNumber: 'SYNTHETIC-PAN-000',
      }),
      'PUT /organisation': ok({ organisationId: 'org-a' }),
    });
    renderApp('/settings/organisation');
    fireEvent.change(await screen.findByLabelText('VAT number (PAN)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.callsTo('PUT /organisation')[0]?.body).toMatchObject({ vatNumber: null }),
    );
  });

  it('refuses a VAT number with other characters before saving', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /organisation': ok({
        ...SETTINGS,
        legalName: 'Synthetic',
        licenceNumber: 'SYNTHETIC-LICENCE-000',
      }),
    });
    renderApp('/settings/organisation');
    const field = await screen.findByLabelText('VAT number (PAN)');
    fireEvent.change(field, { target: { value: 'SYNTHETIC PAN/000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(field).toHaveAccessibleDescription(
      'Use letters, digits and hyphens only, as registered.',
    );
    expect(api.callsTo('PUT /organisation')).toHaveLength(0);
  });

  it('shows other roles the registration without a form', async () => {
    fakeApi({
      'GET /auth/session': ok(sessionAs({ role: 'counsellor' })),
      'GET /organisation': ok(SETTINGS),
    });
    renderApp('/settings/organisation');
    expect(await screen.findByText('Trading name')).toBeInTheDocument();
    expect(screen.getAllByText('Not set yet')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('shows the error state when the settings fail to load', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /organisation': apiError('internal') });
    renderApp('/settings/organisation');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
  });

  it('saves payment instructions and says students see them', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /organisation': ok({
        ...SETTINGS,
        legalName: 'Synthetic Consultancy Private Limited',
        licenceNumber: 'SYNTHETIC-LICENCE-000',
      }),
      'PUT /organisation': ok({ organisationId: 'org-a' }),
    });
    renderApp('/settings/organisation');
    const field = await screen.findByLabelText('Payment instructions');
    expect(field).toHaveAccessibleDescription(/Students see this on the payments page/);
    expect(field).toHaveAccessibleDescription(
      /Bank or digital channels only. Do not ask for cash./,
    );
    fireEvent.change(field, {
      target: { value: 'Synthetic Bank\nAccount SYNTHETIC-ACCOUNT-000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.callsTo('PUT /organisation')[0]?.body).toEqual({
        legalName: 'Synthetic Consultancy Private Limited',
        licenceNumber: 'SYNTHETIC-LICENCE-000',
        paymentInstructions: 'Synthetic Bank\nAccount SYNTHETIC-ACCOUNT-000',
      }),
    );
  });

  it('refuses payment instructions longer than the limit', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /organisation': ok({
        ...SETTINGS,
        legalName: 'Synthetic Consultancy Private Limited',
        licenceNumber: 'SYNTHETIC-LICENCE-000',
      }),
    });
    renderApp('/settings/organisation');
    const field = await screen.findByLabelText('Payment instructions');
    fireEvent.change(field, { target: { value: 'x'.repeat(2001) } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(field).toHaveAccessibleDescription('Keep the instructions under 2000 characters.');
    expect(api.callsTo('PUT /organisation')).toHaveLength(0);
  });

  it('says why the API refused the wording of the payment instructions', async () => {
    fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /organisation': ok({
        ...SETTINGS,
        legalName: 'Synthetic Consultancy Private Limited',
        licenceNumber: 'SYNTHETIC-LICENCE-000',
      }),
      'PUT /organisation': apiError('invalid_input', [
        { path: 'body.paymentInstructions', message: 'Synthetic' },
      ]),
    });
    renderApp('/settings/organisation');
    const field = await screen.findByLabelText('Payment instructions');
    fireEvent.change(field, { target: { value: 'Synthetic Bank' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/wording we never show students/)).toBeInTheDocument();
  });
});
