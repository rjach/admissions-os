import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Progress } from './progress';

describe('Progress', () => {
  it('names the work and reports how far it has got', () => {
    render(<Progress label="Uploading the passport" value={40} />);
    const bar = screen.getByRole('progressbar', { name: 'Uploading the passport' });
    expect(bar).toHaveAttribute('value', '40');
    expect(bar).toHaveAttribute('max', '100');
  });

  it('keeps a value past the end at the end', () => {
    render(<Progress label="Uploading" value={140} />);
    expect(screen.getByRole('progressbar', { name: 'Uploading' })).toHaveAttribute('value', '100');
  });

  it('shows work under way with no value when the amount is not known', () => {
    render(<Progress label="Checking the file" />);
    expect(screen.getByRole('progressbar', { name: 'Checking the file' })).not.toHaveAttribute(
      'value',
    );
  });
});
