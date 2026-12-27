import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './button';
import { LoadingState } from './display';

describe('loading', () => {
  it('names a loading area once for screen readers and shows the same words', () => {
    render(<LoadingState label="Loading remittances" />);
    expect(screen.getByRole('status', { name: 'Loading remittances' })).toBeInTheDocument();
    expect(screen.getByText('Loading remittances')).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws our mark in a pending button and keeps its label', () => {
    render(<Button pending>Saving role</Button>);
    const button = screen.getByRole('button', { name: 'Saving role' });
    expect(button).toBeDisabled();
    expect(button.querySelector('[data-slot="loader"]')).not.toBeNull();
  });
});
