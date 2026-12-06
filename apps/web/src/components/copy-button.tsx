import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

type CopyStatus = 'idle' | 'copied' | 'failed';

/** Copies a value to the clipboard and says whether it worked. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState<CopyStatus>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus('copied');
    } catch {
      // The clipboard can be blocked by the browser; the value is still on screen to select.
      setStatus('failed');
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="outline" onClick={() => void copy()}>
        {status === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {label}
      </Button>
      <p aria-live="polite" className="text-muted-foreground text-sm">
        {status === 'copied' ? 'Copied.' : null}
        {status === 'failed' ? 'Could not copy. Select the text and copy it by hand.' : null}
      </p>
    </div>
  );
}
