import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QrCode } from './qr-code';

describe('QrCode', () => {
  it('draws a named picture', () => {
    render(<QrCode value="otpauth://totp/synthetic" label="Scan to add the account" />);
    expect(screen.getByRole('img', { name: 'Scan to add the account' })).toBeInTheDocument();
  });

  it('draws nothing when the link is too long to fit', () => {
    render(<QrCode value={'x'.repeat(193)} label="Scan to add the account" />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
