import { Button, toast } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { createDownloadLink } from '@/lib/documents-actions';
import { documentFailureMessage } from '@/lib/document-errors';

/**
 * Opens one document in a new tab through a link that expires within
 * minutes. Each link is audited by the API.
 *
 * The tab is opened at the click, before the link exists, because a browser
 * blocks a tab opened later, after a request. If the browser still blocks it,
 * the link is offered for one more click. The link is held only in this
 * component while it is shown, and never stored, cached or put in the address.
 */
export function useOpenDocument(studentId: string) {
  return useOpenFile((documentId) => createDownloadLink(studentId, documentId));
}

/**
 * The same as useOpenDocument, for any short-lived link: a student's document
 * or a compliance file.
 *
 * @param createLink - Asks the API for one audited link that expires within minutes
 */
export function useOpenFile(createLink: (documentId: string) => Promise<{ url: string }>) {
  const [blockedLink, setBlockedLink] = useState<string | null>(null);
  const open = useMutation({
    mutationFn: async ({ documentId, tab }: { documentId: string; tab: Window | null }) => ({
      link: await createLink(documentId),
      tab,
    }),
    onSuccess: ({ link, tab }) => {
      if (tab) tab.location.replace(link.url);
      else setBlockedLink(link.url);
    },
    onError: (error, { tab }) => {
      tab?.close();
      toast.error(documentFailureMessage(error, 'Could not open the document. Try again.'));
    },
  });

  return {
    openDocument: (documentId: string) => {
      setBlockedLink(null);
      const tab = window.open('', '_blank');
      // The new tab must not be able to reach back into this page.
      if (tab) tab.opener = null;
      open.mutate({ documentId, tab });
    },
    isOpening: open.isPending,
    /** A link the browser would not open by itself. Show it once, then forget it. */
    blockedLink,
    forgetBlockedLink: () => setBlockedLink(null),
  };
}

/** The link to click when the browser blocked the new tab. */
export function BlockedLink({ url, onUsed }: { url: string; onUsed: () => void }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onUsed}
      className="text-primary-ink inline-flex items-center gap-1 text-[13px] font-medium hover:underline"
    >
      <ExternalLink aria-hidden="true" className="size-3.5" />
      The browser blocked the new tab. Open the document
    </a>
  );
}

/** A button that opens one document in a new tab. */
export function OpenDocumentButton({
  studentId,
  documentId,
  label = 'Open',
  variant = 'secondary',
}: {
  studentId: string;
  documentId: string;
  label?: string;
  variant?: 'secondary' | 'quiet';
}) {
  const { openDocument, isOpening, blockedLink, forgetBlockedLink } = useOpenDocument(studentId);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        variant={variant}
        size="sm"
        pending={isOpening}
        onClick={() => openDocument(documentId)}
      >
        <ExternalLink aria-hidden="true" />
        {isOpening ? 'Opening' : label}
      </Button>
      {blockedLink ? <BlockedLink url={blockedLink} onUsed={forgetBlockedLink} /> : null}
    </span>
  );
}
