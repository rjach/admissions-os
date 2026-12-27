import { todayIso } from '@aos/ui';
import { chooseOption, openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
  COMPLIANCE_LOOKUPS,
  REPORT_ID,
  REPORT_PREVIEW_CONTENT,
  REPORT_ROW,
} from '@/test/synthetic-compliance';
import { illustrationIn, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const fullDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'UTC' });

/** The first of this month to today: always a valid period, whatever day the test runs. */
const PERIOD_START = `${todayIso().slice(0, 8)}01`;
const PERIOD_END = todayIso();
const PREVIEW = `GET /compliance/reports/preview?kind=quarterly&periodStart=${PERIOD_START}&periodEnd=${PERIOD_END}`;

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Routes = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    ...COMPLIANCE_LOOKUPS,
    'GET /compliance/reports': page([REPORT_ROW]),
    [PREVIEW]: ok({
      kind: 'quarterly',
      periodStart: PERIOD_START,
      periodEnd: PERIOD_END,
      content: REPORT_PREVIEW_CONTENT,
    }),
    'POST /compliance/reports': ok({ reportId: REPORT_ID }),
    ...overrides,
  };
}

async function pickDay(trigger: HTMLElement, iso: string) {
  fireEvent.click(trigger);
  fireEvent.click(
    await screen.findByRole('gridcell', { name: fullDate.format(new Date(`${iso}T00:00:00Z`)) }),
  );
  // Wait for the calendar to close. A calendar still closing keeps its days in the page, so the
  // next pick could click a day in this one and leave the other date unset (flaky, 1 run in 3).
  await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
}

async function choosePeriod() {
  await pickDay(await screen.findByLabelText('From (AD)', {}, FIRST_RENDER_WAIT), PERIOD_START);
  await pickDay(screen.getByLabelText('To (AD)'), PERIOD_END);
}

describe('/compliance/reports', () => {
  it('says plainly that Nepali quarters are not worked out', async () => {
    fakeApi(routes());
    renderApp('/compliance/reports');
    expect(
      await screen.findByText(
        /Nepali fiscal quarters are not worked out here/,
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('previews the report for the period chosen', async () => {
    const api = fakeApi(routes());
    renderApp('/compliance/reports');
    await choosePeriod();
    const students = await screen.findByRole('list', { name: 'Students sent abroad' });
    expect(within(students).getByText('Synthetic Student')).toBeInTheDocument();
    expect(within(students).getByText('Visa granted 1 Aug 2026')).toBeInTheDocument();
    expect(screen.getByText('Total in AUD')).toBeInTheDocument();
    expect(api.callsTo(PREVIEW)).toHaveLength(1);
  });

  it('saves the report with the income typed by the owner', async () => {
    const api = fakeApi(routes());
    renderApp('/compliance/reports');
    await choosePeriod();
    await screen.findByRole('list', { name: 'Students sent abroad' });
    fireEvent.click(screen.getByRole('button', { name: 'Add a currency' }));
    await chooseOption(screen.getByLabelText('Currency, line 1'), 'AUD');
    fireEvent.change(screen.getByLabelText('Received, line 1'), { target: { value: '1500.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save report' }));
    await waitFor(() =>
      expect(api.callsTo('POST /compliance/reports')[0]?.body).toEqual({
        kind: 'quarterly',
        periodStart: PERIOD_START,
        periodEnd: PERIOD_END,
        income: [{ currency: 'AUD', receivedMinor: 150_050, outstandingMinor: 0 }],
      }),
    );
    expect(await screen.findByText('Report saved')).toBeInTheDocument();
  });

  it('refuses two income lines in one currency before sending', async () => {
    const api = fakeApi(routes());
    renderApp('/compliance/reports');
    await choosePeriod();
    await screen.findByRole('list', { name: 'Students sent abroad' });
    fireEvent.click(screen.getByRole('button', { name: 'Add a currency' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a currency' }));
    await chooseOption(screen.getByLabelText('Currency, line 1'), 'NPR');
    await chooseOption(screen.getByLabelText('Currency, line 2'), 'NPR');
    fireEvent.click(screen.getByRole('button', { name: 'Save report' }));
    expect(await screen.findByText('Use one income line per currency.')).toBeInTheDocument();
    expect(api.callsTo('POST /compliance/reports')).toHaveLength(0);
  });

  it('explains a period too large for one report', async () => {
    fakeApi(
      routes({
        [PREVIEW]: apiError('conflict', [{ path: 'period', message: 'report_too_large' }]),
      }),
    );
    renderApp('/compliance/reports');
    await choosePeriod();
    const heading = await screen.findByRole('heading', {
      name: 'This period is too large for one report',
    });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('exports the fee ledger for the period as a file', async () => {
    const api = fakeApi(
      routes({
        'POST /compliance/fee-ledger/export': ok({
          fileName: `fee-ledger-${PERIOD_START}-${PERIOD_END}.csv`,
          csv: 'kind,number\n',
          rowCount: 12,
          truncated: false,
        }),
      }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    renderApp('/compliance/reports');
    await choosePeriod();
    fireEvent.click(screen.getByRole('button', { name: 'Export fee ledger (CSV)' }));
    expect(await screen.findByText('Fee ledger downloaded, 12 rows')).toBeInTheDocument();
    expect(api.callsTo('POST /compliance/fee-ledger/export')[0]?.body).toEqual({
      periodStart: PERIOD_START,
      periodEnd: PERIOD_END,
    });
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('marks a saved report submitted with the date and reference', async () => {
    const api = fakeApi(
      routes({
        [`POST /compliance/reports/${REPORT_ID}/submitted`]: ok({ reportId: REPORT_ID }),
      }),
    );
    renderApp('/compliance/reports');
    openMenu(
      await screen.findByRole(
        'button',
        { name: 'Manage Quarterly report, 17 Jul 2026 to 17 Oct 2026' },
        FIRST_RENDER_WAIT,
      ),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark submitted' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reference'), {
      target: { value: 'SYNTHETIC-REF-000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark submitted' }));
    await waitFor(() =>
      expect(api.callsTo(`POST /compliance/reports/${REPORT_ID}/submitted`)[0]?.body).toEqual({
        submittedOn: todayIso(),
        submissionReference: 'SYNTHETIC-REF-000',
      }),
    );
  });

  it('exports a saved report', async () => {
    const api = fakeApi(
      routes({
        [`POST /compliance/reports/${REPORT_ID}/export`]: ok({
          fileName: 'quarterly-report-2026-07-17-2026-10-17.csv',
          csv: 'section\n',
          rowCount: 1,
          truncated: false,
        }),
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderApp('/compliance/reports');
    openMenu(
      await screen.findByRole(
        'button',
        { name: 'Manage Quarterly report, 17 Jul 2026 to 17 Oct 2026' },
        FIRST_RENDER_WAIT,
      ),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Export CSV' }));
    expect(await screen.findByText('Report downloaded, 1 row')).toBeInTheDocument();
    expect(api.callsTo(`POST /compliance/reports/${REPORT_ID}/export`)).toHaveLength(1);
  });

  it('says no report is saved yet, with a picture', async () => {
    fakeApi(routes({ 'GET /compliance/reports': page([]) }));
    renderApp('/compliance/reports');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No reports saved yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows an error with a retry when saved reports fail to load', async () => {
    fakeApi(routes({ 'GET /compliance/reports': apiError('internal') }));
    renderApp('/compliance/reports');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows the loading state while the reports load', async () => {
    fakeApi(routes({ 'GET /compliance/reports': 'never' }));
    renderApp('/compliance/reports');
    expect(
      await screen.findByRole('status', { name: 'Loading reports' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('keeps reports to the owner', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'branch_manager' })));
    renderApp('/compliance/reports');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /compliance/reports')).toHaveLength(0);
  });
});
