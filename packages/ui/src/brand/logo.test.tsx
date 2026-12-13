import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './logo';

describe('Logo', () => {
  it('shows the name beside the mark', () => {
    render(<Logo product="Admin" />);
    expect(screen.getByText('Admissions').parentElement).not.toHaveClass('sr-only');
  });

  it('hides the name visually but keeps it for screen readers when mark only', () => {
    render(<Logo product="Admin" markOnly />);
    expect(screen.getByText('Admissions').parentElement).toHaveClass('sr-only');
    expect(screen.getByText('Admin')).toBeInTheDocument();
  });
});
