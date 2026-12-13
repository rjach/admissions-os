import { type Conversation } from '@aos/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  FormMessage,
  Input,
  ListSkeleton,
  Select,
  toast,
} from '@aos/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { ErrorState } from '@/components/states';
import { NoRecordsIllustration } from '@/illustrations';
import { sendConversationMessage } from '@/lib/inbox-actions';
import { conversationTemplatesQueryOptions } from '@/lib/inbox-api';
import { sendFailureText } from '@/lib/inbox-errors';
import { blankLabel, templateLanguageName } from '@/lib/inbox-labels';
import { TemplateWordingWarning } from './template-wording-warning';
import { useConversationRefresh } from './use-conversation-refresh';

/** The API's limit on one template value. */
const MAX_TEMPLATE_VALUE_LENGTH = 200;
const PLACEHOLDER_PATTERN = /\{\{(\d+)\}\}/g;

/** The template's body with the values typed so far put in place. Plain text, never markup. */
function previewOf(body: string, values: readonly string[]): string {
  return body.replace(PLACEHOLDER_PATTERN, (placeholder, position: string) => {
    const value = values[Number(position) - 1]?.trim() ?? '';
    return value === '' ? placeholder : value;
  });
}

/**
 * Sends an approved template: the only kind of message WhatsApp allows outside
 * the 24-hour window, and then only to a contact who opted in.
 */
export function TemplateSendDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) {
  const templates = useQuery(conversationTemplatesQueryOptions(conversation.id));
  const refresh = useConversationRefresh(conversation.id);
  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState<string[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const approved = (templates.data?.items ?? []).filter(
    (template) => template.status === 'approved',
  );
  const chosen = approved.find((template) => template.id === templateId);
  const parameterCount = chosen?.parameterCount ?? 0;
  const parameters = Array.from({ length: parameterCount }, (_, index) => values[index] ?? '');
  const send = useMutation({
    mutationFn: () =>
      sendConversationMessage(conversation.id, {
        kind: 'template',
        templateId,
        parameters: parameters.map((value) => value.trim()),
      }),
    onSuccess: async () => {
      toast.success('Sending the template');
      await refresh();
      onClose();
    },
    onError: () => refresh(),
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowErrors(true);
    if (!chosen || parameters.some((value) => value.trim() === '')) return;
    send.mutate();
  }

  function setValue(index: number, value: string) {
    setValues((current) => {
      const next = [...current];
      next[index] = value;
      return next;
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !send.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Send a template</DialogTitle>
            <DialogDescription>
              Only templates Meta approved can be sent. Fill in each blank; the contact sees the
              text below.
            </DialogDescription>
          </DialogHeader>
          {templates.isPending ? (
            <ListSkeleton rows={2} label="Loading templates" />
          ) : templates.isError ? (
            <ErrorState error={templates.error} onRetry={() => void templates.refetch()} />
          ) : approved.length === 0 ? (
            <EmptyState
              illustration={NoRecordsIllustration}
              className="py-6"
              title="No approved templates"
              description="The owner fetches templates from Meta in WhatsApp settings. Only templates Meta approved can be sent."
            />
          ) : (
            <>
              <Field
                label="Template"
                error={showErrors && !chosen ? 'Choose a template.' : undefined}
              >
                <Select
                  value={templateId}
                  onChange={(next) => {
                    setTemplateId(next);
                    setValues([]);
                  }}
                  placeholder="Choose a template"
                  options={approved.map((template) => ({
                    value: template.id,
                    label: template.name,
                    description:
                      template.wordingWarning.length > 0
                        ? `${templateLanguageName(template.language)}. Check its wording.`
                        : templateLanguageName(template.language),
                  }))}
                />
              </Field>
              {chosen && chosen.wordingWarning.length > 0 ? (
                <TemplateWordingWarning categories={chosen.wordingWarning} />
              ) : null}
              {parameters.map((value, index) => (
                <Field
                  key={index}
                  label={blankLabel(index)}
                  error={showErrors && value.trim() === '' ? 'Fill in this blank.' : undefined}
                >
                  <Input
                    placeholder="Text for this blank"
                    autoComplete="off"
                    maxLength={MAX_TEMPLATE_VALUE_LENGTH}
                    value={value}
                    onChange={(event) => setValue(index, event.target.value)}
                  />
                </Field>
              ))}
              {chosen?.bodyText ? (
                <div className="grid gap-1.5">
                  <p className="text-[13px] font-medium">What the contact sees</p>
                  <p className="bg-muted rounded-md px-3 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap">
                    {previewOf(chosen.bodyText, parameters)}
                  </p>
                </div>
              ) : null}
            </>
          )}
          {send.isError ? <FormMessage>{sendFailureText(send.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={send.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={send.isPending} disabled={approved.length === 0}>
              {send.isPending ? 'Sending' : 'Send template'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
