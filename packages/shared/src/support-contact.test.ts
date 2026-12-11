import { describe, expect, it } from 'vitest';
import { SUPPORT_CONTACT, SUPPORT_EMAIL_HREF, SUPPORT_PHONE_HREF } from './support-contact';

describe('the support contact', () => {
  it('links the email address with mailto', () => {
    expect(SUPPORT_EMAIL_HREF).toBe(`mailto:${SUPPORT_CONTACT.email}`);
  });

  it('links the phone number as an international number with nothing but digits after the plus', () => {
    expect(SUPPORT_PHONE_HREF).toMatch(/^tel:\+\d+$/);
    expect(SUPPORT_PHONE_HREF).toBe('tel:+9779864594217');
  });
});
