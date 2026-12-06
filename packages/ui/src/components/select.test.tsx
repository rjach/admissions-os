import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillJsdomGaps } from '../test/jsdom-gaps';
import { Select } from './select';

fillJsdomGaps();

const OPTIONS = [
  { value: 'loan', label: 'Education loan' },
  { value: 'savings', label: 'Savings' },
] as const;

describe('Select', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the placeholder while nothing is chosen', () => {
    render(
      <Select
        aria-label="Funding"
        value=""
        onChange={() => undefined}
        options={OPTIONS}
        placeholder="Not recorded"
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Funding' })).toHaveTextContent('Not recorded');
  });

  it('stays controlled when the first choice is made', () => {
    // Radix warns through console.warn, React through console.error, when a control switches mode.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(
      <Select aria-label="Funding" value="" onChange={() => undefined} options={OPTIONS} />,
    );
    rerender(
      <Select aria-label="Funding" value="loan" onChange={() => undefined} options={OPTIONS} />,
    );
    expect(screen.getByRole('combobox', { name: 'Funding' })).toHaveTextContent('Education loan');
    const switchWarnings = [...warn.mock.calls, ...error.mock.calls].filter((call) =>
      call.some((part) => typeof part === 'string' && part.includes('uncontrolled to controlled')),
    );
    expect(switchWarnings).toEqual([]);
  });
});
