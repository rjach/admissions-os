import {
  CONTACT_CHANNELS,
  NoteTextSchema,
  ShortTextSchema,
  type RecordLeadContactBody,
} from '@aos/shared';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Input,
  Select,
  Textarea,
  todayIso,
  toast,
  type DatePreset,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { ApiError } from '@/lib/api-client';
import { endOfLocalDay } from '@/lib/format';
import { CONTACT_CHANNEL_LABELS, optionsOf } from '@/lib/labels';
import { recordLeadContact } from '@/lib/leads-actions';
import { useLeadRefresh } from './use-lead-refresh';
import { failureSentence } from '@/lib/restricted-errors';

type Channel = (typeof CONTACT_CHANNELS)[number];

const FOLLOW_UP_PRESETS: readonly DatePreset[] = [
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'In a week', days: 7 },
  { label: 'In 2 weeks', days: 14 },
];

interface ContactErrors {
  summary?: string;
  nextAction?: string;
  due?: string;
}

function validate(summary: string, nextAction: string, due: string): ContactErrors {
  const errors: ContactErrors = {};
  if (summary.trim() && !NoteTextSchema.safeParse(summary).success)
    errors.summary = 'This note is too long.';
  if (nextAction.trim() && !ShortTextSchema.safeParse(nextAction).success) {
    errors.nextAction = 'Keep the next action to one short line.';
  }
  if (due && !nextAction.trim()) errors.nextAction = 'Say what happens next, or clear the date.';
  if (nextAction.trim() && !due) errors.due = 'Choose when to follow up.';
  return errors;
}

function bodyOf(
  channel: Channel,
  summary: string,
  nextAction: string,
  due: string,
): RecordLeadContactBody {
  const body: RecordLeadContactBody = { channel };
  if (summary.trim()) body.summary = summary.trim();
  if (nextAction.trim()) {
    body.nextAction = nextAction.trim();
    body.nextActionDueAt = endOfLocalDay(due);
  }
  return body;
}

/**
 * Records a call, message or visit with an enquiry: how, what was said, and
 * what happens next. The summary is kept as a contact note on the lead.
 */
export function RecordContactDialog({
  leadId,
  open,
  onOpenChange,
}: {
  leadId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useLeadRefresh(leadId);
  const [channel, setChannel] = useState<Channel>('phone');
  const [summary, setSummary] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [due, setDue] = useState('');
  const [fieldErrors, setFieldErrors] = useLiveErrors<ContactErrors>({}, errorsNow, [
    channel,
    summary,
    nextAction,
    due,
  ]);
  const record = useMutation({
    mutationFn: () => recordLeadContact(leadId, bodyOf(channel, summary, nextAction, due)),
    onSuccess: async () => {
      toast.success('Contact recorded');
      await refresh();
      close();
    },
  });

  function close() {
    onOpenChange(false);
    record.reset();
    setChannel('phone');
    setSummary('');
    setNextAction('');
    setDue('');
    setFieldErrors({});
  }

  /** The form's checks on what is on screen now. */
  function errorsNow(): ContactErrors {
    return validate(summary, nextAction, due);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    record.mutate();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : !record.isPending && close())}
    >
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Record a contact</DialogTitle>
            <DialogDescription>
              A call, message or visit with this enquiry. The note is kept on the lead and cannot be
              edited later.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="How">
              <Select
                value={channel}
                onChange={setChannel}
                options={optionsOf(CONTACT_CHANNELS, CONTACT_CHANNEL_LABELS)}
              />
            </Field>
            <Field label="What was said" aside="Optional" error={fieldErrors.summary}>
              <Textarea
                placeholder="What was discussed"
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
              />
            </Field>
            <Field label="Next action" aside="Optional" error={fieldErrors.nextAction}>
              <Input
                placeholder="For example: send the course list"
                autoComplete="off"
                value={nextAction}
                onChange={(event) => setNextAction(event.target.value)}
              />
            </Field>
            <Field label="Follow up on" error={fieldErrors.due}>
              <DatePicker
                value={due}
                onChange={setDue}
                min={todayIso()}
                presets={FOLLOW_UP_PRESETS}
                placeholder="No follow-up"
              />
            </Field>
          </div>
          {record.isError ? (
            <FormMessage>
              {record.error instanceof ApiError && record.error.code === 'conflict'
                ? 'This enquiry is now a student. Add a note on the student instead.'
                : failureSentence(record.error, 'Could not record the contact. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={close} disabled={record.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={record.isPending}>
              {record.isPending ? 'Recording' : 'Record contact'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
