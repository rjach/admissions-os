import { PORTAL_TEXT_MAX_LENGTH } from '@aos/shared';
import { Button, ConfirmDialog, Field, FormMessage, Textarea } from '@aos/ui';
import { useMutation, useQueryClient, useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { MessageSquareWarning } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { failedWith, FormError } from '@/components/form-error';
import { MessageItem } from '@/components/message-item';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { NoRecordsState } from '@/components/states';
import { t } from '@/i18n/t';
import { messagesQuery, portalChanges, portalKeys } from '@/lib/portal-api';

/** What a message or complaint box says is wrong with its text, if anything. */
function textProblem(text: string): string | undefined {
  if (text.trim() === '') return t('form.required');
  if (text.trim().length > PORTAL_TEXT_MAX_LENGTH)
    return t('help.tooLong', { max: PORTAL_TEXT_MAX_LENGTH });
  return undefined;
}

/** `/help`: the conversation with the counsellor, a box to write, and a way to complain. */
export function HelpScreen() {
  return (
    <PortalPage title={t('help.title')} description={t('help.description')}>
      <Conversation />
      <Compose />
      <Complaint />
    </PortalPage>
  );
}

function Conversation() {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useSuspenseInfiniteQuery(messagesQuery);
  // Pages come newest first; the conversation reads oldest first.
  const messages = data.pages.flatMap((page) => page.items).reverse();

  if (messages.length === 0) {
    return (
      <NoRecordsState title={t('help.empty.title')} description={t('help.empty.description')} />
    );
  }
  return (
    <section aria-label={t('help.thread')} className="grid gap-3">
      {hasNextPage ? (
        <Button
          variant="quiet"
          size="sm"
          className="justify-self-center"
          pending={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {isFetchingNextPage ? t('help.loadingOlder') : t('help.older')}
        </Button>
      ) : null}
      <ol className="grid gap-2">
        {messages.map((message) => (
          <MessageItem key={message.id} message={message} />
        ))}
      </ol>
    </section>
  );
}

function Compose() {
  const queryClient = useQueryClient();
  const [body, setBody] = useState('');
  const [problem, setProblem] = useState<string | undefined>();
  const send = useMutation({
    mutationFn: portalChanges.sendMessage,
    onSuccess: async () => {
      setBody('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: portalKeys.messages }),
        queryClient.invalidateQueries({ queryKey: portalKeys.home }),
      ]);
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = textProblem(body);
    setProblem(found);
    if (!found) send.mutate(body.trim());
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      <Field label={t('help.compose.label')} error={problem}>
        <Textarea
          placeholder={t('help.compose.placeholder')}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </Field>
      <FormError
        error={send.error}
        message={
          failedWith(send.error, 'organisation_suspended') ? t('form.error.paused') : undefined
        }
      />
      {send.isSuccess && body === '' ? (
        <FormMessage tone="success">{t('help.compose.sent')}</FormMessage>
      ) : null}
      <Button type="submit" className="justify-self-end" pending={send.isPending}>
        {send.isPending ? t('help.compose.pending') : t('help.compose.submit')}
      </Button>
    </form>
  );
}

function Complaint() {
  const [summary, setSummary] = useState('');
  const [problem, setProblem] = useState<string | undefined>();
  const [confirming, setConfirming] = useState(false);
  const raise = useMutation({
    mutationFn: portalChanges.raiseComplaint,
    onSuccess: () => {
      setSummary('');
      setConfirming(false);
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = textProblem(summary);
    setProblem(found);
    if (!found) setConfirming(true);
  }

  return (
    <PortalSection title={t('help.complaint.title')} description={t('help.complaint.description')}>
      <form noValidate onSubmit={submit} className="grid gap-3 p-4">
        <Field label={t('help.complaint.label')} error={problem}>
          <Textarea
            placeholder={t('help.complaint.placeholder')}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
          />
        </Field>
        {raise.data && summary === '' ? (
          <FormMessage tone="success">
            {t('help.complaint.sent', { reference: raise.data.grievanceId })}
          </FormMessage>
        ) : null}
        {confirming ? null : <FormError error={raise.error} />}
        <Button type="submit" variant="secondary" className="justify-self-end">
          {t('help.complaint.submit')}
        </Button>
      </form>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        icon={<MessageSquareWarning />}
        title={t('help.complaint.confirm.title')}
        description={t('help.complaint.confirm.description')}
        confirmLabel={t('help.complaint.submit')}
        pendingLabel={t('help.complaint.pending')}
        cancelLabel={t('action.cancel')}
        pending={raise.isPending}
        onConfirm={() => raise.mutate(summary.trim())}
      >
        <FormError error={raise.error} />
      </ConfirmDialog>
    </PortalSection>
  );
}
