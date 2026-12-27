import {
  can,
  EmailSchema,
  FullNameSchema,
  PassportNumberSchema,
  PhoneSchema,
  STUDY_LEVELS,
  type Role,
  type Student,
  type UpdateStudentProfileBody,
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
  SegmentedControl,
  Select,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { BranchSelect, IntakePicker } from '@/components/pickers';
import { ApiError } from '@/lib/api-client';
import { LANGUAGE_LABELS, optionsOf, STUDY_LEVEL_LABELS } from '@/lib/labels';
import { updateStudentProfile } from '@/lib/students-actions';
import { DateOfBirthField } from './date-of-birth-field';
import { useStudentRefresh } from './use-student-refresh';
import { failureSentence } from '@/lib/restricted-errors';

interface Profile {
  fullName: string;
  phone: string;
  email: string;
  preferredLanguage: 'en' | 'ne';
  branchId: string;
  intake: string | null;
  levelSought: (typeof STUDY_LEVELS)[number] | '';
}

type ProfileErrors = Partial<
  Record<'fullName' | 'phone' | 'email' | 'dateOfBirth' | 'passportNumber', string>
>;

const LANGUAGE_OPTIONS = [
  { value: 'en', label: LANGUAGE_LABELS.en },
  { value: 'ne', label: LANGUAGE_LABELS.ne },
] as const;

function profileOf(student: Student): Profile {
  return {
    fullName: student.fullName,
    phone: student.phone,
    email: student.email ?? '',
    preferredLanguage: student.preferredLanguage,
    branchId: student.branchId,
    intake: student.intake,
    levelSought: student.levelSought ?? '',
  };
}

function changesOf(before: Profile, after: Profile): UpdateStudentProfileBody {
  const changes: UpdateStudentProfileBody = {};
  if (after.fullName !== before.fullName) changes.fullName = after.fullName;
  if (after.phone !== before.phone) changes.phone = after.phone;
  if (after.email.trim() !== before.email) changes.email = after.email.trim() || null;
  if (after.preferredLanguage !== before.preferredLanguage) {
    changes.preferredLanguage = after.preferredLanguage;
  }
  if (after.branchId !== before.branchId) changes.branchId = after.branchId;
  if (after.intake !== before.intake) changes.intake = after.intake;
  if (after.levelSought !== before.levelSought) changes.levelSought = after.levelSought || null;
  return changes;
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'forbidden') {
    return 'Only a manager can move a student to another branch.';
  }
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'That branch is closed or not one you work in.';
  }
  return failureSentence(error, 'Could not save the profile. Try again.');
}

/**
 * Edits the student's profile. Identity fields are replaced, never shown
 * here: leaving them empty keeps what is recorded.
 */
export function EditProfileDialog({
  student,
  role,
  onClose,
}: {
  student: Student;
  role: Role;
  onClose: () => void;
}) {
  const refresh = useStudentRefresh(student.id);
  const before = profileOf(student);
  const [profile, setProfile] = useState(before);
  const [dateOfBirth, setDateOfBirth] = useState({ iso: '', incomplete: false });
  const [passportNumber, setPassportNumber] = useState('');
  const [fieldErrors, setFieldErrors] = useLiveErrors<ProfileErrors>({}, errorsNow, [
    profile,
    dateOfBirth,
    passportNumber,
  ]);
  const set = <Key extends keyof Profile>(key: Key, value: Profile[Key]) =>
    setProfile((previous) => ({ ...previous, [key]: value }));

  const changes: UpdateStudentProfileBody = {
    ...changesOf(before, profile),
    ...(dateOfBirth.iso ? { dateOfBirth: dateOfBirth.iso } : {}),
    ...(passportNumber.trim() ? { passportNumber: passportNumber.trim() } : {}),
  };
  const save = useMutation({
    mutationFn: () => updateStudentProfile(student.id, changes),
    onSuccess: async () => {
      toast.success('Profile saved');
      await refresh();
      onClose();
    },
  });

  function validate(): ProfileErrors {
    const errors: ProfileErrors = {};
    if (!FullNameSchema.safeParse(profile.fullName).success)
      errors.fullName = 'Enter their full name.';
    if (!PhoneSchema.safeParse(profile.phone).success) errors.phone = 'Enter a phone number.';
    if (profile.email.trim() && !EmailSchema.safeParse(profile.email.trim()).success) {
      errors.email = 'Enter a valid email address, or leave it empty.';
    }
    if (dateOfBirth.incomplete)
      errors.dateOfBirth = 'Choose the day, month and year, or none of them.';
    if (passportNumber.trim() && !PassportNumberSchema.safeParse(passportNumber).success) {
      errors.passportNumber = 'Use the letters and digits as printed in the passport.';
    }
    return errors;
  }

  /** The form's checks on what is on screen now. */
  function errorsNow(): ProfileErrors {
    return validate();
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    save.mutate();
  }

  const managesBranch = can(role, 'student.assign');

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Edit profile</DialogTitle>
            <DialogDescription>
              Each change is recorded on the student’s timeline.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Full name" error={fieldErrors.fullName}>
              <Input
                placeholder={FIELD_EXAMPLES.nameAsOnPassport}
                autoComplete="off"
                value={profile.fullName}
                onChange={(event) => set('fullName', event.target.value)}
              />
            </Field>
            <Field label="Phone" error={fieldErrors.phone}>
              <Input
                placeholder={FIELD_EXAMPLES.phone}
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={profile.phone}
                onChange={(event) => set('phone', event.target.value)}
              />
            </Field>
            <Field label="Email" aside="Optional" error={fieldErrors.email}>
              <Input
                placeholder={FIELD_EXAMPLES.email}
                type="email"
                autoComplete="off"
                value={profile.email}
                onChange={(event) => set('email', event.target.value)}
              />
            </Field>
            <Field label="Language for messages">
              <SegmentedControl
                value={profile.preferredLanguage}
                onChange={(preferredLanguage) => set('preferredLanguage', preferredLanguage)}
                options={LANGUAGE_OPTIONS}
              />
            </Field>
            {managesBranch ? (
              <Field label="Branch">
                <BranchSelect
                  value={profile.branchId}
                  onChange={(branchId) => set('branchId', branchId)}
                />
              </Field>
            ) : null}
            <Field label="Level of study" aside="Optional">
              <Select
                value={profile.levelSought}
                onChange={(levelSought) => set('levelSought', levelSought)}
                options={optionsOf(STUDY_LEVELS, STUDY_LEVEL_LABELS)}
                placeholder="Not decided yet"
              />
            </Field>
            <Field label="Intake" aside="Optional">
              <IntakePicker
                value={profile.intake}
                onChange={(intake) => set('intake', intake)}
                placeholder="Not decided yet"
              />
            </Field>
            <DateOfBirthField
              label={
                student.sensitive.dateOfBirth.isSet
                  ? 'Replace date of birth (AD)'
                  : 'Date of birth (AD)'
              }
              value=""
              onChange={(iso, incomplete) => setDateOfBirth({ iso, incomplete })}
              error={fieldErrors.dateOfBirth}
              hint="Leave empty to keep what is recorded."
            />
            <Field
              label={
                student.sensitive.passportNumber.isSet
                  ? 'Replace passport number'
                  : 'Passport number'
              }
              hint="Leave empty to keep what is recorded."
              error={fieldErrors.passportNumber}
            >
              <Input
                placeholder="Type a new number to replace it"
                autoComplete="off"
                spellCheck={false}
                className="font-mono uppercase"
                value={passportNumber}
                onChange={(event) => setPassportNumber(event.target.value)}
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
              {save.isPending ? 'Saving' : 'Save profile'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
