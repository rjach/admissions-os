import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { INVOICE_DETAIL } from '@/test/synthetic-settings';
import { PlatformInvoice } from './platform-invoice';

describe('platform invoice', () => {
  it('keeps the totals outside the strip that scrolls sideways on a phone', () => {
    render(<PlatformInvoice invoice={INVOICE_DETAIL} />);
    const lines = screen.getByRole('region', { name: 'Lines on this invoice' });
    expect(within(lines).queryByText('Total')).not.toBeInTheDocument();
    const totals = screen.getByRole('group', { name: 'Totals' });
    expect(within(totals).getByText('Total')).toBeInTheDocument();
    expect(within(totals).getByText('Outstanding')).toBeInTheDocument();
  });

  it('lets a keyboard reach the lines strip to scroll it', () => {
    render(<PlatformInvoice invoice={INVOICE_DETAIL} />);
    expect(screen.getByRole('region', { name: 'Lines on this invoice' })).toHaveAttribute(
      'tabindex',
      '0',
    );
  });
});
