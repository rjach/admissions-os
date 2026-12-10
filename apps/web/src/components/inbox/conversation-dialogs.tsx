import {
  OPT_IN_SOURCES,
  SearchTextSchema,
  type Conversation,
  type LinkConversationBody,
  type OptInSource,
  type Role,
} from '@aos/shared';
import {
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
  SegmentedControl,
  Select,
  todayIso,
  toast,
  useDebouncedValue,
  type ComboboxOption,
} from '@aos/ui';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { StudentPicker } from '@/components/applications/record-pickers';
import { PAST_PRESETS } from '@/components/fees/payment-fields';
import { MemberPicker } from '@/components/pickers';
import { endOfLocalDay } from '@/lib/format';
import { assignConversation, linkConversation, recordOptIn } from '@/lib/inbox-actions';
import { assignFailureText } from '@/lib/inbox-errors';
import { OPT_IN_SOURCE_LABELS } from '@/lib/inbox-labels';
import { LEAD_STAGE_LABELS } from '@/lib/labels';
import { leadListQueryOptions, leadSearchQueryOptions } from '@/lib/leads-api';
import { useConversationRefresh } from './use-conversation-refresh';
import { failureSentence } from '@/lib/restricted-errors';

/**
 * Roles a conversation can be assigned to (`inbox.update`). Documentation
 * officers read their students' conversations but are not assigned them.
 */
const INBOX_ROLES: readonly Role[] = ['owner', 'branch_manager', 'counsellor', 'front_desk'];
/** Managers assign to anyone; others may only take an unassigned conversation for themselves. */
const MANAGER_ROLES: readonly Role[] = ['owner', 'branch_manager'];

/** Gives the conversation to a colleague, or leaves it unassigned. */
export function AssignConversationDialog({
  conversation,
  role,
  onClose,
}: {
  conversation: Conversation;
  role: Role;
  onClose: () => void;
}) {
  const refresh = useConversationRefresh(conversation.id);
  const isManager = MANAGER_ROLES.includes(role);
  const current = conversation.assignedTo?.id ?? null;
  const [memberId, setMemberId] = useState<string | null>(current);
  const assign = useMutation({
    mutationFn: () => assignConversation(conversation.id, memberId),
    onSuccess: async () => {
      toast.success(memberId ? 'Conversation assigned' : 'Conversation unassigned');
      await refresh();
      onClose();
    },
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    assign.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !assign.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Assign conversation</DialogTitle>
            <DialogDescription>
              {isManager
                ? 'The person you choose replies to this contact and sees it under Mine.'
                : 'Choose yourself to take this conversation. A manager can assign it to anyone.'}
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Assigned to"
            hint={isManager ? 'Clear it to leave the conversation unassigned.' : undefined}
          >
            <MemberPicker
              value={memberId}
              onChange={setMemberId}
              roles={INBOX_ROLES}
              placeholder="Unassigned"
              clearable={isManager}
              {...(conversation.assignedTo ? { selectedLabel: conversation.assignedTo.name } : {})}
            />
          </Field>
          {assign.isError ? <FormMessage>{assignFailureText(assign.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={assign.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={assign.isPending} disabled={memberId === current}>
              {assign.isPending ? 'Saving' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const NO_LEAD_FILTERS = {};

/**
 * Pick an enquiry by name. Before anything is typed it offers the first page
 * of the person's enquiries; typing searches on the server by name, phone or
 * email. The text travels in a request body, never the address.
 */
function LeadPicker({
  value,
  onChange,
  ...field
}: {
  value: string | null;
  onChange: (leadId: string | null) => void;
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const [text, setText] = useState('');
  const settled = useDebouncedValue(text.trim());
  const searching = SearchTextSchema.safeParse(settled).success;
  const listed = useInfiniteQuery({
    ...leadListQueryOptions(NO_LEAD_FILTERS),
    enabled: !searching,
  });
  const found = useInfiniteQuery({
    ...leadSearchQueryOptions(NO_LEAD_FILTERS, settled),
    enabled: searching,
  });
  const source = searching ? found : listed;
  const options: ComboboxOption[] = (source.data?.pages.flatMap((page) => page.items) ?? [])
    .filter((lead) => lead.stage !== 'converted')
    .map((lead) => ({
      value: lead.id,
      label: lead.fullName,
      description: LEAD_STAGE_LABELS[lead.stage],
    }));
  return (
    <Combobox
      value={value}
      onChange={onChange}
      options={options}
      onSearchChange={setText}
      placeholder="Choose an enquiry"
      searchPlaceholder="Search by name, phone or email"
      emptyText={source.isError ? 'Could not load enquiries' : 'No enquiry matches'}
      loading={source.isFetching && options.length === 0}
      {...field}
    />
  );
}

type LinkKind = 'student' | 'lead';

const LINK_KIND_OPTIONS = [
  { value: 'student', label: 'Student' },
  { value: 'lead', label: 'Enquiry' },
] as const;

/** Links the conversation to the student or enquiry it is about, chosen by name. */
export function LinkConversationDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) {
  const refresh = useConversationRefresh(conversation.id);
  const [kind, setKind] = useState<LinkKind>(conversation.link?.kind ?? 'student');
  const [recordId, setRecordId] = useState<string | null>(null);
  const [showError, setShowError] = useState(false);
  const link = useMutation({
    mutationFn: (body: LinkConversationBody) => linkConversation(conversation.id, body),
    onSuccess: async () => {
      toast.success('Conversation linked');
      await refresh();
      onClose();
    },
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowError(true);
    if (!recordId) return;
    link.mutate(kind === 'student' ? { kind, studentId: recordId } : { kind, leadId: recordId });
  }

  const missing = showError && !recordId;
  return (
    <Dialog open onOpenChange={(open) => !open && !link.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Link to a student or enquiry</DialogTitle>
            <DialogDescription>
              The conversation then shows on the right record, and the upload link and AI
              suggestions can be used for a student.
            </DialogDescription>
          </DialogHeader>
          <SegmentedControl
            aria-label="Link to"
            value={kind}
            onChange={(next) => {
              setKind(next);
              setRecordId(null);
            }}
            options={LINK_KIND_OPTIONS}
          />
          {kind === 'student' ? (
            <Field label="Student" error={missing ? 'Choose a student.' : undefined}>
              <StudentPicker value={recordId} onChange={(studentId) => setRecordId(studentId)} />
            </Field>
          ) : (
            <Field label="Enquiry" error={missing ? 'Choose an enquiry.' : undefined}>
              <LeadPicker value={recordId} onChange={setRecordId} />
            </Field>
          )}
          {link.isError ? (
            <FormMessage>
              {failureSentence(
                link.error,
                'Could not link the conversation. The record may no longer be yours to see. Try again.',
              )}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={link.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={link.isPending}>
              {link.isPending ? 'Linking' : 'Link'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const SOURCE_OPTIONS = OPT_IN_SOURCES.map((source) => ({
  value: source,
  label: OPT_IN_SOURCE_LABELS[source],
}));

/**
 * Records that the contact agreed to receive template messages: how, and on
 * which day. Only an agreement the contact actually gave.
 */
export function RecordOptInDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) {
  const refresh = useConversationRefresh(conversation.id);
  const today = todayIso();
  const [source, setSource] = useState<OptInSource | ''>('');
  const [agreedOn, setAgreedOn] = useState(today);
  const [showError, setShowError] = useState(false);
  const record = useMutation({
    mutationFn: (chosen: OptInSource) =>
      recordOptIn(conversation.id, {
        source: chosen,
        // Today is recorded as now by the API; an earlier day as the end of that day.
        ...(agreedOn === today ? {} : { agreedAt: endOfLocalDay(agreedOn) }),
      }),
    onSuccess: async () => {
      toast.success('Opt-in recorded');
      await refresh();
      onClose();
    },
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowError(true);
    if (source === '') return;
    record.mutate(source);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !record.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Record opt-in</DialogTitle>
            <DialogDescription>
              Record only an agreement the contact gave you. With it, approved templates can be sent
              outside the 24-hour window. Your name and the time are recorded.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="How the contact agreed"
            error={showError && source === '' ? 'Choose how the contact agreed.' : undefined}
          >
            <Select
              value={source}
              onChange={setSource}
              options={SOURCE_OPTIONS}
              placeholder="Choose how"
            />
          </Field>
          <Field label="Day they agreed">
            <DatePicker
              value={agreedOn}
              onChange={setAgreedOn}
              max={today}
              presets={PAST_PRESETS}
            />
          </Field>
          {record.isError ? (
            <FormMessage>
              {failureSentence(record.error, 'Could not record the opt-in. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={record.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={record.isPending}>
              {record.isPending ? 'Recording' : 'Record opt-in'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
