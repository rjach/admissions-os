import { chooseSegment } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  checklistItem,
  checklistOf,
  DOCUMENT_ID,
  EXTRACTION_ID,
  fileAiViewOf,
  FINDING_ID,
  findingOf,
  illustrationIn,
  LOOKUPS,
  page,
  SECOND_DOCUMENT_ID,
  STUDENT,
  STUDENT_ID,
  SYNTHETIC_VERSION,
} from '@/test/synthetic-records';

/*
  AI reading and findings on the review screen (Release 1, area 3). Synthetic
  values only; the words fake, forged, fraud, suspicious and genuine must
  never appear (claims-and-wording.md).
*/

const PATH = `/review/${STUDENT_ID}`;
const STUDENT_PATH = `/students/${STUDENT_ID}`;
const AI_VIEW = `GET ${STUDENT_PATH}/document-ai`;
const DOCUMENT_FINDINGS = `GET ${STUDENT_PATH}/findings?documentId=${DOCUMENT_ID}&status=open`;
const ALL_DOCUMENT_FINDINGS = `GET ${STUDENT_PATH}/findings?documentId=${DOCUMENT_ID}`;
const REVEAL_READING = `POST ${STUDENT_PATH}/extractions/${EXTRACTION_ID}/reveal`;
const REVEAL_FINDING = `POST ${STUDENT_PATH}/findings/${FINDING_ID}/reveal`;
const DECIDE = `POST ${STUDENT_PATH}/findings/${FINDING_ID}/decision`;
const RUN_CHECK = `POST ${STUDENT_PATH}/consistency-checks`;
const READ = `POST ${STUDENT_PATH}/documents/${DOCUMENT_ID}/read`;
const BANNED_WORDS = /fake|forged|fraud|suspicious|genuine/i;

const SYNTHETIC_SURNAME = 'SYNTHETIC-SURNAME-A';
const OTHER_SURNAME = 'SYNTHETIC-SURNAME-B';

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STUDENT_PATH}`]: ok(STUDENT),
    [`GET ${STUDENT_PATH}/checklist`]: ok(
      checklistOf({
        fileReviewState: 'documents_awaiting_review',
        items: [
          checklistItem({
            status: 'uploaded',
            currentDocument: SYNTHETIC_VERSION,
            openFindingCount: 1,
          }),
        ],
      }),
    ),
    [AI_VIEW]: ok(fileAiViewOf()),
    [DOCUMENT_FINDINGS]: page([findingOf()]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

// The first lookup also waits for the route's chunks to load, which is slow on a busy CI runner.
const FIRST_RENDER_WAIT = { timeout: 3000 };

async function readingSection() {
  const heading = await screen.findByRole('heading', { name: 'What AI read' }, FIRST_RENDER_WAIT);
  const section = heading.closest('section');
  if (!section) throw new Error('No section around What AI read');
  return section;
}

async function findingsSection() {
  const heading = await screen.findByRole('heading', { name: 'Findings' }, FIRST_RENDER_WAIT);
  const section = heading.closest('section');
  if (!section) throw new Error('No section around Findings');
  return section;
}

describe('what AI read from a document', () => {
  it('shows the fields masked, marked as AI, with confidence and where on the page', async () => {
    fakeApi(routes());
    renderApp(PATH);
    const section = await readingSection();
    const fields = await within(section).findByRole('list', { name: 'Fields read by AI' });
    expect(within(section).getByText('Read by AI')).toBeInTheDocument();
    expect(within(fields).getAllByText('Hidden')).toHaveLength(2);
    expect(within(fields).getByText('Low confidence')).toBeInTheDocument();
    expect(within(fields).getByText('Needs a person to check')).toBeInTheDocument();
    expect(within(fields).getByText('Page 1, top right')).toBeInTheDocument();
    expect(within(fields).getByText('Page 1, bottom left')).toBeInTheDocument();
    expect(screen.queryByText(SYNTHETIC_SURNAME)).not.toBeInTheDocument();
  });

  it('shows the values only after an audited reveal, and hides them again', async () => {
    const api = fakeApi(
      routes({
        [REVEAL_READING]: ok({
          studentId: STUDENT_ID,
          extractionId: EXTRACTION_ID,
          aiProduced: true,
          values: [
            { key: 'surname', valueAsWritten: SYNTHETIC_SURNAME, script: 'latin', date: null },
            {
              key: 'date_of_birth',
              valueAsWritten: '2000-01-01',
              script: null,
              date: { calendar: 'AD', year: 2000, month: 1, day: 1, normalisedAd: '2000-01-01' },
            },
          ],
        }),
      }),
    );
    renderApp(PATH);
    const section = await readingSection();
    fireEvent.click(await within(section).findByRole('button', { name: 'Show values' }));
    expect(await within(section).findByText(SYNTHETIC_SURNAME)).toBeInTheDocument();
    expect(api.callsTo(REVEAL_READING)).toHaveLength(1);
    fireEvent.click(within(section).getByRole('button', { name: 'Hide values' }));
    await waitFor(() =>
      expect(within(section).queryByText(SYNTHETIC_SURNAME)).not.toBeInTheDocument(),
    );
  });

  it('offers no way to edit the document, and says corrections are recorded instead', async () => {
    fakeApi(routes());
    renderApp(PATH);
    const section = await readingSection();
    await within(section).findByRole('list', { name: 'Fields read by AI' });
    expect(within(section).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(section).getByText(/the document is not changed/)).toBeInTheDocument();
  });

  it.each([
    ['turned_off', 'AI reading is turned off for your organisation.'],
    ['not_set_up', 'AI reading is not set up yet.'],
    ['switched_off', 'AI reading is switched off for now.'],
    ['consent_missing', 'The student has not consented to AI reading.'],
    ['budget_used', 'Your organisation’s AI allowance for this month is used.'],
  ])('explains AI reading is off (%s) and review still works', async (reason, sentence) => {
    fakeApi(
      routes({
        [AI_VIEW]: ok(
          fileAiViewOf({
            aiReading: { available: false, reason },
            documents: [
              {
                documentId: DOCUMENT_ID,
                checklistItemId: 'x',
                documentType: 'np.passport',
                nameEn: 'Synthetic passport',
                readable: true,
                extraction: null,
              },
            ],
          }),
        ),
        [DOCUMENT_FINDINGS]: page([]),
      }),
    );
    renderApp(PATH);
    const section = await readingSection();
    const heading = await within(section).findByRole('heading', { name: 'AI reading is off' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(within(section).getByText(new RegExp(sentence))).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /Read with AI/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve document' })).toBeInTheDocument();
  });

  it('uses the API’s own words for why AI reading is off', async () => {
    fakeApi(
      routes({
        [AI_VIEW]: ok(
          fileAiViewOf({
            aiReading: {
              available: false,
              reason: 'turned_off',
              explanationEn: 'Synthetic explanation from the API.',
            },
            documents: [],
          }),
        ),
        [DOCUMENT_FINDINGS]: page([]),
      }),
    );
    renderApp(PATH);
    const section = await readingSection();
    expect(
      await within(section).findByText(/Synthetic explanation from the API\./),
    ).toBeInTheDocument();
  });

  it('asks AI to read the document when AI reading is on', async () => {
    const api = fakeApi(
      routes({
        [AI_VIEW]: ok(
          fileAiViewOf({
            aiReading: { available: true, reason: null },
            documents: [
              {
                documentId: DOCUMENT_ID,
                checklistItemId: 'x',
                documentType: 'np.passport',
                nameEn: 'Synthetic passport',
                readable: true,
                extraction: null,
              },
            ],
          }),
        ),
        [READ]: ok({ studentId: STUDENT_ID, documentId: DOCUMENT_ID }),
      }),
    );
    renderApp(PATH);
    const section = await readingSection();
    fireEvent.click(await within(section).findByRole('button', { name: 'Read with AI' }));
    await waitFor(() => expect(api.callsTo(READ)).toHaveLength(1));
    expect(await screen.findByText(/Reading requested/)).toBeInTheDocument();
  });

  function unreadPassport(reading: Record<string, unknown> | null) {
    return fileAiViewOf({
      aiReading: { available: true, reason: null },
      documents: [
        {
          documentId: DOCUMENT_ID,
          checklistItemId: 'x',
          documentType: 'np.passport',
          nameEn: 'Synthetic passport',
          readable: true,
          extraction: null,
          reading,
        },
      ],
    });
  }

  it('shows a reading that is waiting, then the fields as soon as it is saved, without a reload', async () => {
    const api = fakeApi(
      routes({ [AI_VIEW]: ok(unreadPassport({ status: 'queued', failure: null })) }),
    );
    renderApp(PATH);
    const section = await readingSection();
    expect(
      await within(section).findByRole('status', { name: 'AI is reading this document' }),
    ).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /Read with AI/ })).not.toBeInTheDocument();

    api.answer(AI_VIEW, ok(fileAiViewOf({ aiReading: { available: true, reason: null } })));
    expect(
      await within(section).findByRole('list', { name: 'Fields read by AI' }, { timeout: 10_000 }),
    ).toBeInTheDocument();
  });

  it.each([
    ['ai_did_not_answer', /did not answer in time/],
    ['budget_used', /allowance for this month is used/],
    ['answer_not_usable', /could not give a usable reading/],
  ])(
    'says why a reading did not finish (%s) and offers to read again',
    async (failure, sentence) => {
      fakeApi(routes({ [AI_VIEW]: ok(unreadPassport({ status: 'failed', failure })) }));
      renderApp(PATH);
      const section = await readingSection();
      const heading = await within(section).findByRole('heading', {
        name: 'AI could not read this document',
      });
      expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
      expect(within(section).getByText(sentence)).toBeInTheDocument();
      expect(
        within(section).getByRole('button', { name: 'Read again with AI' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve document' })).toBeInTheDocument();
    },
  );

  it('keeps the review working when what AI read cannot be loaded', async () => {
    fakeApi(routes({ [AI_VIEW]: apiError('internal') }));
    renderApp(PATH);
    const section = await readingSection();
    const heading = await within(section).findByRole('heading', {
      name: 'Could not load what AI read',
    });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(within(section).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve document' })).toBeInTheDocument();
  });

  it('shows the loading state while what AI read is loading', async () => {
    fakeApi(routes({ [AI_VIEW]: 'never' }));
    renderApp(PATH);
    expect(await screen.findByRole('status', { name: 'Loading what AI read' })).toBeInTheDocument();
  });
});

describe('findings on a document under review', () => {
  it('states what differs in neutral words, with the disclaimer, evidence and source', async () => {
    fakeApi(routes());
    renderApp(PATH);
    const section = await findingsSection();
    expect(
      await within(section).findByText(
        'The surname differs between Synthetic passport and Citizenship certificate.',
      ),
    ).toBeInTheDocument();
    expect(
      within(section).getByText(/They do not check whether a document is authentic/),
    ).toBeInTheDocument();
    expect(within(section).getByText('Values read by AI')).toBeInTheDocument();
    expect(
      within(section).getByText('Synthetic passport: Surname, Page 1, top right'),
    ).toBeInTheDocument();
    // The replaced document is named from the packs, never by its code.
    expect(within(section).getByText('Citizenship certificate')).toBeInTheDocument();
    expect(within(section).getByText(/Compared by fixed rules/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(BANNED_WORDS);
  });

  it('reveals the two compared values only on request', async () => {
    const api = fakeApi(
      routes({
        [REVEAL_FINDING]: ok({
          studentId: STUDENT_ID,
          findingId: FINDING_ID,
          values: [
            {
              documentId: DOCUMENT_ID,
              key: 'surname',
              valueAsWritten: SYNTHETIC_SURNAME,
              calendar: null,
              normalisedAd: null,
            },
            {
              documentId: SECOND_DOCUMENT_ID,
              key: 'surname',
              valueAsWritten: OTHER_SURNAME,
              calendar: null,
              normalisedAd: null,
            },
          ],
        }),
      }),
    );
    renderApp(PATH);
    const section = await findingsSection();
    expect(within(section).queryByText(OTHER_SURNAME)).not.toBeInTheDocument();
    fireEvent.click(await within(section).findByRole('button', { name: 'Show the values' }));
    const values = await within(section).findByRole('list', { name: 'Values compared' });
    expect(within(values).getByText(SYNTHETIC_SURNAME)).toBeInTheDocument();
    expect(within(values).getByText(OTHER_SURNAME)).toBeInTheDocument();
    expect(api.callsTo(REVEAL_FINDING)).toHaveLength(1);
  });

  it('records a decision with its reason', async () => {
    const api = fakeApi(
      routes({
        [DECIDE]: ok({ studentId: STUDENT_ID, findingId: FINDING_ID, status: 'accepted' }),
      }),
    );
    renderApp(PATH);
    const section = await findingsSection();
    fireEvent.click(await within(section).findByRole('button', { name: 'Record a decision' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    expect(await within(dialog).findByText('Write the reason.')).toBeInTheDocument();
    chooseSegment('Variation');
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Synthetic reason: the name verification letter covers this spelling.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    await waitFor(() =>
      expect(api.callsTo(DECIDE)[0]?.body).toEqual({
        outcome: 'accepted',
        reason: 'Synthetic reason: the name verification letter covers this spelling.',
      }),
    );
    expect(await screen.findByText('Decision recorded')).toBeInTheDocument();
  });

  it('says plainly when a colleague decided the finding first', async () => {
    fakeApi(routes({ [DECIDE]: apiError('conflict') }));
    renderApp(PATH);
    const section = await findingsSection();
    fireEvent.click(await within(section).findByRole('button', { name: 'Record a decision' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'Synthetic reason: checked against the passport.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    expect(
      await within(dialog).findByText(/Someone decided this while you were looking/),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows a decided finding with who decided and why', async () => {
    fakeApi(
      routes({
        [ALL_DOCUMENT_FINDINGS]: page([
          findingOf({
            status: 'resolved',
            resolutionNote: 'Synthetic note: the passport is the reference.',
            decidedBy: { id: 'm1', name: 'Synthetic Officer' },
            decidedAt: '2026-12-04T10:00:00.000Z',
          }),
        ]),
      }),
    );
    renderApp(PATH);
    const section = await findingsSection();
    await within(section).findByText(/The surname differs/);
    chooseSegment('All');
    expect(await within(section).findByText(/Resolved by Synthetic Officer/)).toBeInTheDocument();
    expect(
      within(section).getByText('Synthetic note: the passport is the reference.'),
    ).toBeInTheDocument();
    expect(
      within(section).queryByRole('button', { name: 'Record a decision' }),
    ).not.toBeInTheDocument();
  });

  it('shows no open findings with an illustration, without saying the file is in order', async () => {
    fakeApi(routes({ [DOCUMENT_FINDINGS]: page([]) }));
    renderApp(PATH);
    const section = await findingsSection();
    const heading = await within(section).findByRole('heading', { name: 'No open findings' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(within(section).getByText(/A person still reviews it/)).toBeInTheDocument();
  });

  it('says nothing has been compared while no document is read', async () => {
    fakeApi(
      routes({
        [AI_VIEW]: ok(fileAiViewOf({ documents: [] })),
        [DOCUMENT_FINDINGS]: page([]),
      }),
    );
    renderApp(PATH);
    const section = await findingsSection();
    const heading = await within(section).findByRole('heading', { name: 'Nothing compared yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(within(section).getByText(/AI reading is not set up yet/)).toBeInTheDocument();
  });

  it('shows an error with a retry when the findings cannot be loaded', async () => {
    fakeApi(routes({ [DOCUMENT_FINDINGS]: apiError('internal') }));
    renderApp(PATH);
    const section = await findingsSection();
    const heading = await within(section).findByRole('heading', {
      name: 'Could not load the findings',
    });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Approve document' })).toBeInTheDocument();
  });

  it('runs the consistency check and says what it found', async () => {
    const api = fakeApi(
      routes({
        [RUN_CHECK]: ok({
          studentId: STUDENT_ID,
          extractionsCompared: 2,
          findingsOpened: 1,
          findingsOutdated: 0,
        }),
      }),
    );
    renderApp(PATH);
    const section = await findingsSection();
    fireEvent.click(await within(section).findByRole('button', { name: 'Run consistency check' }));
    await waitFor(() => expect(api.callsTo(RUN_CHECK)).toHaveLength(1));
    expect(
      await screen.findByText('Check finished. 2 readings compared, one new finding.'),
    ).toBeInTheDocument();
  });
});
