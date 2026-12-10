/**
 * How a consultancy reaches Admissions OS: to pay, change plan, restore a
 * suspended account or follow up a deletion request (founder, 10 December
 * 2026). Fixed values, not configuration. Shown to owners and finance only,
 * never in the student portal: students contact their consultancy.
 */
export const SUPPORT_CONTACT = {
  email: 'hello@rojanacharya.com',
  /** As printed. `SUPPORT_PHONE_HREF` is the dialable form. */
  phone: '+977-9864594217',
} as const;

export const SUPPORT_EMAIL_HREF = `mailto:${SUPPORT_CONTACT.email}`;

/** `tel:` takes the number without the separator, which some dialers refuse. */
export const SUPPORT_PHONE_HREF = `tel:${SUPPORT_CONTACT.phone.replaceAll('-', '')}`;
