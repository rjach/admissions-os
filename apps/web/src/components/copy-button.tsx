import { Button, toast } from '@aos/ui';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** Copies a value to the clipboard and says whether it worked. */
export function CopyButton({ value, label }: { value: string; label: string }) {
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
    <Button type="button" variant="secondary" onClick={copy}>
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? 'Copied' : label}
    </Button>
  );
}
