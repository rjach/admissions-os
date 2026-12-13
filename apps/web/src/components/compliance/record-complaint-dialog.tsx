import { SearchTextSchema, STAFF_GRIEVANCE_CHANNELS } from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Button,
  Combobox,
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
  SegmentedControl,
  Select,
  Textarea,
  todayIso,
  toast,
  useDebouncedValue,
  type ComboboxOption,
  type DatePreset,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { BranchSelect, MemberPicker } from '@/components/pickers';
import { ApiError } from '@/lib/api-client';
import { createGrievance, type CreateGrievanceBody } from '@/lib/compliance-actions';
import { complainantSearchQueryOptions, complianceKeys } from '@/lib/compliance-api';
import { complianceFailureMessage } from '@/lib/compliance-errors';
import { GRIEVANCE_CHANNEL_LABELS } from '@/lib/compliance-labels';
import { optionsOf } from '@/lib/labels';

type Channel = (typeof STAFF_GRIEVANCE_CHANNELS)[number];
type ComplainantKind = 'student' | 'other';

const SHORT_TEXT_MAX = 120;
const SUMMARY_MAX = 4000;

const RECEIVED_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];

const COMPLAINANT_OPTIONS = [
  { value: 'student', label: 'A student' },
  { value: 'other', label: 'Someone else' },
] as const satisfies readonly { value: ComplainantKind; label: string }[];

export interface ComplaintDraft {
  receivedOn: string;
  channel: Channel | '';
  branchId: string;
  complainantKind: ComplainantKind;
  student: { id: string; fullName: string } | null;
  name: string;
  contact: string;
  summary: string;
  assigneeId: string | null;
}

export interface ComplaintErrors {
  receivedOn?: string;
  channel?: string;
  branchId?: string;
  student?: string;
  name?: string;
  contact?: string;
  summary?: string;
}

function shortTextError(value: string, missing: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return missing;
  if (trimmed.length > SHORT_TEXT_MAX) return 'Keep this shorter.';
  return undefined;
}

/**
 * What is missing or wrong in a complaint before it is sent.
 *
 * @param today - `YYYY-MM-DD`; a complaint cannot be received after it
 */
export function complaintErrorsOf(draft: ComplaintDraft, today: string): ComplaintErrors {
  const errors: ComplaintErrors = {};
  if (!draft.receivedOn || draft.receivedOn > today) {
    errors.receivedOn = 'Choose the day the complaint was received.';
  }
  if (!draft.channel) errors.channel = 'Choose how it was received.';
  if (!draft.branchId) errors.branchId = 'Choose the office that received it.';
  if (draft.complainantKind === 'student') {
    if (!draft.student) errors.student = 'Choose the student by name.';
  } else {
    const name = shortTextError(draft.name, 'Write the name of the person complaining.');
    if (name) errors.name = name;
    const contact = shortTextError(draft.contact, 'Write a phone number or email to reply to.');
    if (contact) errors.contact = contact;
  }
  const summary = draft.summary.trim();
  if (!summary) errors.summary = 'Say what the complaint is about.';
  else if (summary.length > SUMMARY_MAX) errors.summary = 'Keep the summary shorter.';
  return errors;
}

function bodyOf(draft: ComplaintDraft): CreateGrievanceBody | null {
  if (!draft.channel) return null;
  const complainant =
    draft.complainantKind === 'student' && draft.student
      ? { studentId: draft.student.id }
      : { name: draft.name.trim(), contact: draft.contact.trim() };
  return {
    receivedOn: draft.receivedOn,
    channel: draft.channel,
    branchId: draft.branchId,
    complainant,
    summary: draft.summary.trim(),
    ...(draft.assigneeId ? { assignedMemberId: draft.assigneeId } : {}),
  };
}

function failureOf(error: unknown): string {
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'The office, student or person chosen is not one you can record against. Choose again.';
  }
  return complianceFailureMessage(error, 'Could not record the complaint. Try again.');
}

/**
 * Records a complaint (Release 1 plan, area 7). Anyone on staff may: the
 * front desk takes most of them. The complainant is a student picked by name,
 * or a name and a way to reply. Staff who cannot search students record a
 * name and contact.
 */
export function RecordComplaintDialog({
  canPickStudent,
  onClose,
}: {
  canPickStudent: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ComplaintDraft>({
    receivedOn: todayIso(),
    channel: '',
    branchId: '',
    complainantKind: canPickStudent ? 'student' : 'other',
    student: null,
    name: '',
    contact: '',
    summary: '',
    assigneeId: null,
  });
  const [errors, setErrors] = useLiveErrors<ComplaintErrors>({}, errorsNow, [draft]);
  const record = useMutation({
    mutationFn: createGrievance,
    onSuccess: async () => {
      toast.success('Complaint recorded');
      await Promise.all(
        [complianceKeys.grievances(), complianceKeys.board()].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      onClose();
    },
  });
  const set = (next: Partial<ComplaintDraft>) => setDraft((previous) => ({ ...previous, ...next }));

  /** The form's checks on what is on screen now. */
  function errorsNow(): ComplaintErrors {
    return complaintErrorsOf(draft, todayIso());
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    const body = bodyOf(draft);
    if (Object.keys(next).length > 0 || !body) return;
    record.mutate(body);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !record.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Record a complaint</DialogTitle>
            <DialogDescription>
              Write what the person said, in plain words. Each step taken afterwards is added to the
              record and kept.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Received on" error={errors.receivedOn}>
                <DatePicker
                  value={draft.receivedOn}
                  onChange={(receivedOn) => set({ receivedOn })}
                  max={todayIso()}
                  presets={RECEIVED_PRESETS}
                />
              </Field>
              <Field label="Received by" error={errors.channel}>
                <Select<Channel>
                  value={draft.channel}
                  onChange={(channel) => set({ channel })}
                  options={optionsOf(STAFF_GRIEVANCE_CHANNELS, GRIEVANCE_CHANNEL_LABELS)}
                  placeholder="Choose how"
                />
              </Field>
            </div>
            <Field label="Office" error={errors.branchId}>
              <BranchSelect value={draft.branchId} onChange={(branchId) => set({ branchId })} />
            </Field>
            {canPickStudent ? (
              <Field label="Who complained">
                <SegmentedControl
                  value={draft.complainantKind}
                  onChange={(complainantKind) => set({ complainantKind })}
                  options={COMPLAINANT_OPTIONS}
                />
              </Field>
            ) : null}
            {draft.complainantKind === 'student' ? (
              <Field label="Student" error={errors.student}>
                <ComplainantStudentPicker
                  value={draft.student}
                  onChange={(student) => set({ student })}
                />
              </Field>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Name" error={errors.name}>
                  <Input
                    placeholder={FIELD_EXAMPLES.personName}
                    autoComplete="off"
                    value={draft.name}
                    onChange={(event) => set({ name: event.target.value })}
                  />
                </Field>
                <Field label="Phone or email" error={errors.contact}>
                  <Input
                    placeholder="Phone number or email address"
                    autoComplete="off"
                    value={draft.contact}
                    onChange={(event) => set({ contact: event.target.value })}
                  />
                </Field>
              </div>
            )}
            <Field label="What the complaint is about" error={errors.summary}>
              <Textarea
                placeholder="What happened, in their words"
                value={draft.summary}
                onChange={(event) => set({ summary: event.target.value })}
              />
            </Field>
            <Field
              label="Who will handle it"
              aside="Optional"
              hint="A manager can assign it later."
            >
              <MemberPicker
                value={draft.assigneeId}
                onChange={(assigneeId) => set({ assigneeId })}
                placeholder="Not assigned yet"
                clearable
              />
            </Field>
          </div>
          {record.isError ? <FormMessage>{failureOf(record.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={record.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={record.isPending}>
              {record.isPending ? 'Recording' : 'Record complaint'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Pick a student by name. Typing searches on the server; the text travels
 * in a request body, never the address, and each search is audited.
 */
function ComplainantStudentPicker({
  value,
  onChange,
  ...field
}: {
  value: { id: string; fullName: string } | null;
  onChange: (student: { id: string; fullName: string } | null) => void;
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const [text, setText] = useState('');
  const settled = useDebouncedValue(text.trim());
  const searching = SearchTextSchema.safeParse(settled).success;
  const found = useQuery({ ...complainantSearchQueryOptions(settled), enabled: searching });
  const students = searching ? (found.data?.items ?? []) : [];
  const options: ComboboxOption[] = students.map((student) => ({
    value: student.id,
    label: student.fullName,
  }));
  return (
    <Combobox
      value={value?.id ?? null}
      onChange={(studentId) =>
        onChange(
          students
            .filter((student) => student.id === studentId)
            .map((student) => ({ id: student.id, fullName: student.fullName }))[0] ?? null,
        )
      }
      options={options}
      onSearchChange={setText}
      placeholder="Choose a student"
      searchPlaceholder="Search by name"
      emptyText={
        !searching
          ? 'Type at least two letters of the name'
          : found.isError
            ? 'Could not search. Try again.'
            : 'No student matches'
      }
      loading={searching && found.isFetching}
      {...(value ? { selectedLabel: value.fullName } : {})}
      {...field}
    />
  );
}
