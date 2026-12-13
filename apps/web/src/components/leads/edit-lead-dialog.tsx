import {
  EmailSchema,
  FullNameSchema,
  PhoneSchema,
  STUDY_LEVELS,
  type Lead,
  type UpdateLeadBody,
} from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Button,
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
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { IntakePicker } from '@/components/pickers';
import { ApiError } from '@/lib/api-client';
import { optionsOf, STUDY_LEVEL_LABELS } from '@/lib/labels';
import { updateLead } from '@/lib/leads-actions';
import { useLeadRefresh } from './use-lead-refresh';
import { failureSentence } from '@/lib/restricted-errors';

type Level = (typeof STUDY_LEVELS)[number];

interface LeadDetails {
  fullName: string;
  phone: string;
  email: string;
  levelSought: Level | '';
  preferredIntake: string | null;
}

type DetailErrors = Partial<Record<'fullName' | 'phone' | 'email', string>>;

function detailsOf(lead: Lead): LeadDetails {
  return {
    fullName: lead.fullName,
    phone: lead.phone,
    email: lead.email ?? '',
    levelSought: lead.levelSought ?? '',
    preferredIntake: lead.preferredIntake,
  };
}

function validate(details: LeadDetails): DetailErrors {
  const errors: DetailErrors = {};
  if (!FullNameSchema.safeParse(details.fullName).success) errors.fullName = 'Enter their name.';
  if (!PhoneSchema.safeParse(details.phone).success) errors.phone = 'Enter a phone number.';
  if (details.email.trim() && !EmailSchema.safeParse(details.email.trim()).success) {
    errors.email = 'Enter a valid email address, or leave it empty.';
  }
  return errors;
}

/** Only the fields that changed: the API records each change on the lead. */
function changesOf(before: LeadDetails, after: LeadDetails): UpdateLeadBody {
  const changes: UpdateLeadBody = {};
  if (after.fullName !== before.fullName) changes.fullName = after.fullName;
  if (after.phone !== before.phone) changes.phone = after.phone;
  if (after.email.trim() !== before.email) changes.email = after.email.trim() || null;
  if (after.levelSought !== before.levelSought) changes.levelSought = after.levelSought || null;
  if (after.preferredIntake !== before.preferredIntake)
    changes.preferredIntake = after.preferredIntake;
  return changes;
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'Another enquiry already has this phone number, or this enquiry is now a student.';
  }
  return failureSentence(error, 'Could not save the details. Try again.');
}

/** Corrects or completes what is known about an enquiry while it is qualified. */
export function EditLeadDialog({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const refresh = useLeadRefresh(lead.id);
  const before = detailsOf(lead);
  const [details, setDetails] = useState(before);
  const [fieldErrors, setFieldErrors] = useLiveErrors<DetailErrors>({}, errorsNow, [details]);
  const changes = changesOf(before, details);
  const set = <Key extends keyof LeadDetails>(key: Key, value: LeadDetails[Key]) =>
    setDetails((previous) => ({ ...previous, [key]: value }));
  const save = useMutation({
    mutationFn: () => updateLead(lead.id, changes),
    onSuccess: async () => {
      toast.success('Details saved');
      await refresh();
      onClose();
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): DetailErrors {
    return validate(details);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    save.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Edit details</DialogTitle>
            <DialogDescription>Each change is recorded on the enquiry.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Full name" error={fieldErrors.fullName}>
              <Input
                placeholder={FIELD_EXAMPLES.personName}
                autoComplete="off"
                value={details.fullName}
                onChange={(event) => set('fullName', event.target.value)}
              />
            </Field>
            <Field label="Phone" error={fieldErrors.phone}>
              <Input
                placeholder={FIELD_EXAMPLES.phone}
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={details.phone}
                onChange={(event) => set('phone', event.target.value)}
              />
            </Field>
            <Field label="Email" aside="Optional" error={fieldErrors.email}>
              <Input
                placeholder={FIELD_EXAMPLES.email}
                type="email"
                autoComplete="off"
                value={details.email}
                onChange={(event) => set('email', event.target.value)}
              />
            </Field>
            <Field label="Level of study" aside="Optional">
              <Select
                value={details.levelSought}
                onChange={(levelSought) => set('levelSought', levelSought)}
                options={optionsOf(STUDY_LEVELS, STUDY_LEVEL_LABELS)}
                placeholder="Not discussed yet"
              />
            </Field>
            <Field label="Preferred intake" aside="Optional">
              <IntakePicker
                value={details.preferredIntake}
                onChange={(preferredIntake) => set('preferredIntake', preferredIntake)}
                placeholder="Not discussed yet"
              />
            </Field>
          </div>
          {save.isError ? <FormMessage>{failureMessage(save.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              pending={save.isPending}
              disabled={Object.keys(changes).length === 0}
            >
              {save.isPending ? 'Saving' : 'Save details'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
