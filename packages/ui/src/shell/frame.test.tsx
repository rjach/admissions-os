import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Section } from './frame';

describe('Section', () => {
  // jsdom has no layout, so the guard is the class itself: without `min-w-0` a grid
  // item grows to its widest child, and a wide table scrolls the whole page at 360px.
  it('can shrink below a wide child, so the child scrolls instead of the page', () => {
    render(
      <Section title="Synthetic section">
        <div data-testid="wide-child" />
      </Section>,
    );
    const section = screen.getByRole('region', { name: 'Synthetic section' });
    const card = screen.getByTestId('wide-child').parentElement;
    expect(section).toHaveClass('min-w-0');
    expect(card).toHaveClass('min-w-0');
  });
});
