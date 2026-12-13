import { Button } from './button';
import { toast } from './toaster';
import { Check, Copy, KeyRound } from 'lucide-react';
import { useState } from 'react';

/**
 * A secret link shown once: an invite. It is not stored anywhere in the
 * browser; leaving the page loses it, and a new invite replaces it.
 *
 * @param label - What the link is ("Invite link")
 * @param recipient - Who it is for, such as their email; on its own line, and it breaks anywhere so a long address never widens the dialog
 * @param value - The link
 */
export function CopyOnce({
  label,
  recipient,
  value,
}: {
  label: string;
  recipient?: string;
  value: string;
}) {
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
    <div className="bg-card shadow-raised grid min-w-0 gap-3 rounded-lg p-4">
      <div className="flex items-start gap-3">
        <span className="bg-primary-soft text-primary-ink flex size-8 shrink-0 items-center justify-center rounded-full">
          <KeyRound aria-hidden="true" className="size-4" />
        </span>
        <div className="grid min-w-0 gap-0.5">
          <p className="text-sm font-medium">{label}</p>
          {recipient ? (
            <p className="text-muted-foreground text-[13px] [overflow-wrap:anywhere]">
              {recipient}
            </p>
          ) : null}
        </div>
      </div>
      <div className="bg-muted grid min-w-0 gap-2 rounded-md p-2 sm:flex sm:items-center sm:p-1 sm:pl-3">
        <code className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs">
          {value}
        </code>
        <Button
          size="sm"
          variant={copied ? 'secondary' : 'default'}
          onClick={copy}
          className="w-full sm:w-auto"
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
      <p className="text-muted-foreground text-[13px] leading-snug">
        Shown once. Send it to the person yourself; it is not emailed and cannot be shown again.
      </p>
    </div>
  );
}
