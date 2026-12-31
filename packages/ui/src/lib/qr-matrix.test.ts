import { describe, expect, it } from 'vitest';
import { QR_SIZE, qrMatrix } from './qr-matrix';

/** The same shape and length as the link the API makes (platform/auth/totp.ts). */
const ENROLMENT_LINK =
  'otpauth://totp/Admissions%20OS:Staff%20sign-in?secret=SYNTHETICSECRETKEY23SYNTHETICKEY&issuer=Admissions%20OS&algorithm=SHA1&digits=6&period=30';

/**
 * That link's code, one hexadecimal number per row, leftmost module first. Read back
 * correctly by Apple's Vision barcode reader on 31 December 2026, so a change here means
 * the code must be scanned again before it ships.
 */
const SCANNED_ROWS = [
  '1fc8b7f77f97f',
  '104a888257741',
  '175eccb90e35d',
  '174daaec0825d',
  '174deefffe85d',
  '104cb747dec41',
  '1fd555555557f',
  '00165dc693e00',
  '1dfecf7e974c4',
  '122c4083a109b',
  '18e58a9ebb11f',
  '11bbce2478c11',
  '0873bbf31fe79',
  '0d0eaa95b301f',
  '0b787fd5a02af',
  '0e246aa0bb602',
  '1c69cfe57be31',
  '010868b098811',
  '094d762568b2f',
  '1f093208717b1',
  '1dc8557fb1a79',
  '18921158110a5',
  '1fffc0feb13fb',
  '1d1719c677712',
  '1951fed63fd53',
  '0d17ca474a111',
  '17f4b87e4bdf7',
  '0f3fcea1b05c0',
  '0b49bb31b3150',
  '0816aaea09005',
  '1b6bff3f029d3',
  '129222e8b39e1',
  '19e3de59f38aa',
  '1fa042ccbb34f',
  '02db6779d36e7',
  '11af33f932998',
  '0df5551fff8aa',
  '1b2911901a9ab',
  '08c04c0f193cb',
  '0e29d91253de9',
  '1c785ffe315f2',
  '001048474031f',
  '1fd7ab5679553',
  '105aec479911a',
  '1757bbffb1df3',
  '1746aaab2bbb2',
  '175bb33d99bdc',
  '10522268b991a',
  '1fd9ddfdf5f2b',
];

function toHex(row: boolean[]): string {
  const bits = row.map((dark) => (dark ? '1' : '0')).join('');
  return Number.parseInt(bits, 2).toString(16).padStart(13, '0');
}

describe('qrMatrix', () => {
  it('draws the code a barcode reader has read back', () => {
    expect(qrMatrix(ENROLMENT_LINK)?.map(toHex)).toEqual(SCANNED_ROWS);
  });

  it('takes the longest text that fits and refuses one byte more', () => {
    expect(qrMatrix('x'.repeat(192))).toHaveLength(QR_SIZE);
    expect(qrMatrix('x'.repeat(193))).toBeNull();
  });

  it('counts bytes, not characters', () => {
    expect(qrMatrix('न'.repeat(65))).toBeNull();
  });
});
