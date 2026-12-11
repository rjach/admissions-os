import { SUPPORT_CONTACT, SUPPORT_EMAIL_HREF, SUPPORT_PHONE_HREF } from '@aos/shared';

const LINK = 'text-primary-ink font-medium underline-offset-4 hover:underline';

/**
 * "hello@… or +977-…": Admissions OS support's email and phone as links, for
 * owners and finance. Never in the student portal: students contact their
 * consultancy.
 */
export function SupportContactLinks() {
  return (
    <>
      <a href={SUPPORT_EMAIL_HREF} className={LINK}>
        {SUPPORT_CONTACT.email}
      </a>{' '}
      or{' '}
      <a href={SUPPORT_PHONE_HREF} className={LINK}>
        {SUPPORT_CONTACT.phone}
      </a>
    </>
  );
}
