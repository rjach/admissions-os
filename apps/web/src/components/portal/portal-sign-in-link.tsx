import { CopyButton } from '@/components/copy-button';

/**
 * The organisation's portal sign-in link, for staff to send whenever a
 * student has lost their way back in. Unlike the invite link it is not a
 * secret: every sign-in needs a code sent to the student's email.
 */
export function PortalSignInLink({ url }: { url: string }) {
  return (
    <div className="grid grid-cols-1 gap-2 border-t p-4">
      <p className="text-sm font-medium">Portal sign-in link</p>
      <div className="bg-muted flex min-w-0 items-center gap-2 rounded-md p-1 pl-3">
        <code className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs">
          {url}
        </code>
        <CopyButton value={url} label="Copy link" accessibleLabel="Copy sign-in link" size="sm" />
      </div>
      <p className="text-muted-foreground text-[13px] leading-snug">
        You can send this to the student at any time, for example after they sign out. It is not
        secret on its own: every sign-in needs a code sent to the student’s email.
      </p>
    </div>
  );
}
