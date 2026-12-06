import { Button, toast } from '@aos/ui';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** Copies a value to the clipboard and says whether it worked. */
export function CopyButton({
  value,
  label,
  accessibleLabel,
  size = 'default',
}: {
  value: string;
  label: string;
  /** A fuller name for screen readers when several copy buttons share a short label: "Copy the course code". */
  accessibleLabel?: string;
  size?: 'default' | 'sm';
}) {
  const [copied, setCopied] = useState(false);

  function copy() {
    void navigator.clipboard.writeText(value).then(
      () => {
        setCopied(true);
        toast.success('Copied');
      },
      // The clipboard can be blocked by the browser; the value is still on screen to select.
      () => toast.error('Could not copy. Select the text and copy it by hand.'),
    );
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size={size}
      onClick={copy}
      {...(accessibleLabel ? { 'aria-label': accessibleLabel } : {})}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? 'Copied' : label}
    </Button>
  );
}
