import { ORGANISATION_SUSPENDED_MESSAGE, SUPPORT_READ_ONLY_MESSAGE } from '@aos/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { ErrorState, NoAccessState, NoRecordsState, RecordNotFoundState } from './index';

// The SVG files are replaced by a plain element: these tests are about what the
// states say and do, not about the drawings.
vi.mock('@/illustrations', () => {
  const Illustration = () => <svg data-testid="illustration" />;
  return {
    AllDoneIllustration: Illustration,
    ComingLaterIllustration: Illustration,
    ErrorIllustration: Illustration,
    NoAccessIllustration: Illustration,
    NoRecordsIllustration: Illustration,
    NoResultsIllustration: Illustration,
    NotFoundIllustration: Illustration,
  };
});

describe('NoRecordsState', () => {
  it('shows the illustration, the title, the reason and the action', () => {
    render(
      <NoRecordsState
        title="No students yet"
        description="Students you add will appear here."
        action={<button type="button">Add a student</button>}
      />,
    );
    expect(screen.getByTestId('illustration')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No students yet' })).toBeInTheDocument();
    expect(screen.getByText('Students you add will appear here.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add a student' })).toBeInTheDocument();
  });

  it('is announced to screen readers', () => {
    render(<NoRecordsState title="No students yet" description="None" />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});

describe('ErrorState', () => {
  it('shows the request reference for support', () => {
    const error = new ApiError({
      code: 'internal',
      message: 'internal detail',
      status: 500,
      requestId: 'req-42',
    });
    render(<ErrorState error={error} />);
    expect(screen.getByText(/req-42/)).toBeInTheDocument();
  });

  it('never shows the raw error message', () => {
    render(<ErrorState error={new Error('database password is wrong')} />);
    expect(screen.queryByText(/database password/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument();
  });

  it('offers a retry and calls it', () => {
    const onRetry = vi.fn();
    render(<ErrorState error={new Error('x')} onRetry={onRetry} />);
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows the no-access state for a forbidden error', () => {
    const error = new ApiError({ code: 'forbidden', message: 'x', status: 403 });
    render(<ErrorState error={error} />);
    expect(screen.getByRole('heading', { name: /do not have access/ })).toBeInTheDocument();
  });

  it.each([
    ['organisation_suspended', ORGANISATION_SUSPENDED_MESSAGE],
    ['support_read_only', SUPPORT_READ_ONLY_MESSAGE],
  ] as const)('says the safe sentence for %s, never the server’s words', (code, sentence) => {
    render(<ErrorState error={new ApiError({ code, message: 'server words', status: 403 })} />);
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(screen.getByTestId('illustration')).toBeInTheDocument();
    expect(screen.queryByText('server words')).not.toBeInTheDocument();
  });
});

describe('NoAccessState', () => {
  it('tells the person who to ask', () => {
    render(<NoAccessState />);
    expect(screen.getByText(/Ask the owner/)).toBeInTheDocument();
  });
});

describe('heading level', () => {
  it('makes a record that cannot be shown the page title, so the page keeps one level-one heading', () => {
    render(
      <RecordNotFoundState
        title="This student is not available"
        description="They do not exist, or they are not one of the students you work with."
        action={null}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'This student is not available' }),
    ).toBeInTheDocument();
  });

  it('keeps a no-access state inside a page at level two', () => {
    render(<NoAccessState />);
    expect(screen.getByRole('heading', { level: 2 })).toBeInTheDocument();
  });

  it('makes a whole-page error the level-one heading when asked', () => {
    render(<ErrorState error={new Error('offline')} headingLevel={1} />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Something went wrong' }),
    ).toBeInTheDocument();
  });
});
