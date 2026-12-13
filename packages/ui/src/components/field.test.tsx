import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fillJsdomGaps } from '../test/jsdom-gaps';
import { SegmentedControl } from './choice';
import { Field } from './field';
import { Input } from './input';

fillJsdomGaps();

const CURRENCIES = [
  { value: 'NPR', label: 'NPR' },
  { value: 'AUD', label: 'AUD' },
] as const;

describe('Field', () => {
  it('names a text box by its label', () => {
    render(
      <Field label="Bank">
        <Input placeholder="Name of the sending bank" />
      </Field>,
    );
    expect(screen.getByRole('textbox', { name: 'Bank' })).toBeInTheDocument();
  });

  // A <label for> cannot name a radio group, which is a div (QA B-017).
  it('names a segmented control by its label', () => {
    render(
      <Field label="Currency">
        <SegmentedControl value="AUD" onChange={() => undefined} options={CURRENCIES} />
      </Field>,
    );
    expect(screen.getByRole('radiogroup', { name: 'Currency' })).toBeInTheDocument();
  });

  it('keeps a name the control gives itself', () => {
    render(
      <Field label="Currency">
        <SegmentedControl
          aria-label="Currency of the course fee"
          value="AUD"
          onChange={() => undefined}
          options={CURRENCIES}
        />
      </Field>,
    );
    expect(
      screen.getByRole('radiogroup', { name: 'Currency of the course fee' }),
    ).toBeInTheDocument();
  });
});
