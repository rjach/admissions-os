import { UiRoot } from '@aos/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeApi, ok } from '@/test/fake-api';
import { BRANCH_ID, COUNSELLOR_ID, OFFICER_ID } from '@/test/synthetic-records';
import { MemberPicker } from './pickers';

const DIRECTORY = {
  items: [
    {
      id: COUNSELLOR_ID,
      name: 'Synthetic Counsellor',
      role: 'counsellor',
      branchIds: [BRANCH_ID],
      hasQualificationRecord: false,
    },
    {
      id: OFFICER_ID,
      name: 'Synthetic Qualified',
      role: 'counsellor',
      branchIds: [BRANCH_ID],
      hasQualificationRecord: true,
    },
  ],
  nextCursor: null,
};

function renderPicker(noteMissingQualification: boolean) {
  fakeApi({ 'GET /members/directory?limit=100': ok(DIRECTORY) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <UiRoot>
        <MemberPicker
          aria-label="Counsellor"
          value={null}
          onChange={() => undefined}
          noteMissingQualification={noteMissingQualification}
        />
      </UiRoot>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByLabelText('Counsellor'));
}

describe('MemberPicker', () => {
  it('notes beside a counsellor’s name that there is no qualification record', async () => {
    renderPicker(true);
    const option = await screen.findByRole('option', { name: /Synthetic Counsellor/ });
    expect(option).toHaveTextContent('Counsellor · No qualification record');
    expect(screen.getByRole('option', { name: /Synthetic Qualified/ })).not.toHaveTextContent(
      'No qualification record',
    );
  });

  it('leaves the note out where qualifications do not matter', async () => {
    renderPicker(false);
    const option = await screen.findByRole('option', { name: /Synthetic Counsellor/ });
    expect(option).not.toHaveTextContent('No qualification record');
  });
});
