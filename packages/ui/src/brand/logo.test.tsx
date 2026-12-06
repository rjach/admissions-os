import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Logo } from './logo';

// The unit test config has no SVG component transform; the mark is decorative here.
vi.mock('./logo-mark.svg?react', () => ({ default: () => null }));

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
