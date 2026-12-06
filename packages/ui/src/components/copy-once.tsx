import { Button } from './button';
import { toast } from './toaster';
import { Check, Copy, KeyRound } from 'lucide-react';
import { useState } from 'react';

/**
 * A secret link shown once: an invite. It is not stored anywhere in the
 * browser; leaving the page loses it, and a new invite replaces it.
 */
export function CopyOnce({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  function copy() {
    void navigator.clipboard.writeText(value).then(
      () => {
        setCopied(true);
        toast.success('Link copied');
      },
      () => toast.error('Could not copy. Select the link and copy it yourself.'),
    );
  }

  return (
    <div className="bg-card shadow-raised grid gap-3 rounded-lg p-4">
      <div className="flex items-start gap-3">
        <span className="bg-primary-soft text-primary-ink flex size-8 shrink-0 items-center justify-center rounded-full">
          <KeyRound aria-hidden="true" className="size-4" />
        </span>
        <div className="grid gap-0.5">
          <p className="text-sm font-medium">{label}</p>
          <p className="text-muted-foreground text-[13px] leading-snug">
            Shown once. Send it to the person yourself; it is not emailed and cannot be shown again.
          </p>
        </div>
      </div>
      <div className="bg-muted flex items-center gap-2 rounded-md p-1 pl-3">
        <code className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs">
          {value}
        </code>
        <Button size="sm" variant={copied ? 'secondary' : 'default'} onClick={copy}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
    </div>
  );
}
