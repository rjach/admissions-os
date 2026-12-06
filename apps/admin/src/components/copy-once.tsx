import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * A secret link shown once: an invite. It is not stored anywhere in the
 * browser; leaving the page loses it, and a new invite replaces it.
 */
export function CopyOnce({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="bg-muted space-y-2 rounded-md p-4">
      <p className="text-sm font-medium">{label}</p>
      <p className="text-muted-foreground text-xs">
        Shown once. Send it to the person yourself; it is not emailed and cannot be shown again.
      </p>
      <code className="bg-background block rounded border p-2 text-xs break-all">{value}</code>
      <Button
        variant="outline"
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => {
            setCopied(true);
          });
        }}
      >
        {copied ? (
          <Check aria-hidden="true" className="size-4" />
        ) : (
          <Copy aria-hidden="true" className="size-4" />
        )}
        {copied ? 'Copied' : 'Copy link'}
      </Button>
    </div>
  );
}
