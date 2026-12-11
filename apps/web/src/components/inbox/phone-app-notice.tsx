import { Smartphone } from 'lucide-react';

/**
 * Messages typed in the WhatsApp Business app on the office phone are not
 * reported to us by Meta's Cloud API webhook, so the inbox cannot show them.
 * Said on the inbox and on WhatsApp settings so nobody trusts a gap.
 */
export function PhoneAppNotice() {
  return (
    <p className="flex items-start gap-2 leading-snug">
      <Smartphone aria-hidden="true" className="mt-px size-4 shrink-0" />
      <span>Replies typed in the WhatsApp Business app on the phone do not appear here yet.</span>
    </p>
  );
}
