import {
  can,
  EmailSchema,
  FullNameSchema,
  PassportNumberSchema,
  PhoneSchema,
  STUDY_LEVELS,
  type CreateStudentBody,
  type Role,
} from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Button,
  Crumb,
  Field,
  FieldGroup,
  FormMessage,
  Input,
  Page,
  PageHeader,
  SegmentedControl,
  Select,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { PageLoading, PageNoAccess } from '@/components/page-states';
import { BranchSelect, IntakePicker, MemberPicker } from '@/components/pickers';
import { DateOfBirthField } from '@/components/students/date-of-birth-field';
import { ApiError } from '@/lib/api-client';
import { homeKeys } from '@/lib/home-api';
import { LANGUAGE_LABELS, optionsOf, STUDY_LEVEL_LABELS } from '@/lib/labels';
import { directoryQueryOptions } from '@/lib/members-api';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { studentKeys } from '@/lib/students-api';
import { createStudent } from '@/lib/students-actions';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { failureSentence } from '@/lib/restricted-errors';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>
      <Link to="/students">Students</Link>
    </Crumb>
    <Crumb current>New student</Crumb>
  </>
);

const COUNSELLOR_ROLES: readonly Role[] = ['owner', 'branch_manager', 'counsellor'];
const LANGUAGE_OPTIONS = [
  { value: 'en', label: LANGUAGE_LABELS.en },
  { value: 'ne', label: LANGUAGE_LABELS.ne },
] as const;

export const Route = createFileRoute('/_authed/students/new')({
  head: () => pageHead('New student', 'Students'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'student.create')) return;
    void context.queryClient.query(directoryQueryOptions).catch(ignorePrefetchFailure);
    await context.queryClient.query(branchPickerQueryOptions);
  },
  pendingComponent: () => <PageLoading crumbs={crumbs} label="Loading the form" width="narrow" />,
  component: NewStudentScreen,
});

function NewStudentScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'student.create')) return <PageNoAccess crumbs={crumbs} />;
  return <NewStudentForm role={role} />;
}

interface StudentForm {
  fullName: string;
  phone: string;
  email: string;
  preferredLanguage: 'en' | 'ne';
  branchId: string;
  counsellorMemberId: string | null;
  intake: string | null;
  levelSought: (typeof STUDY_LEVELS)[number] | '';
  dateOfBirth: string;
  dateOfBirthIncomplete: boolean;
  passportNumber: string;
}

type StudentErrors = Partial<
  Record<'fullName' | 'phone' | 'email' | 'branchId' | 'dateOfBirth' | 'passportNumber', string>
>;

function validate(form: StudentForm): StudentErrors {
  const errors: StudentErrors = {};
  if (!FullNameSchema.safeParse(form.fullName).success) errors.fullName = 'Enter their full name.';
  if (!PhoneSchema.safeParse(form.phone).success) errors.phone = 'Enter a phone number.';
  if (form.email.trim() && !EmailSchema.safeParse(form.email.trim()).success) {
    errors.email = 'Enter a valid email address, or leave it empty.';
  }
  if (!form.branchId) errors.branchId = 'Choose the branch that works with this student.';
  if (form.dateOfBirthIncomplete)
    errors.dateOfBirth = 'Choose the day, month and year, or none of them.';
  if (form.passportNumber.trim() && !PassportNumberSchema.safeParse(form.passportNumber).success) {
    errors.passportNumber = 'Use the letters and digits as printed in the passport.';
  }
  return errors;
}

function bodyOf(form: StudentForm): CreateStudentBody {
  const body: CreateStudentBody = {
    fullName: form.fullName,
    phone: form.phone,
    preferredLanguage: form.preferredLanguage,
    branchId: form.branchId,
    // Australia is the only destination in Release 1 (docs/00-vision-and-scope.md).
    destinationCountry: 'AU',
  };
  if (form.email.trim()) body.email = form.email.trim();
  if (form.counsellorMemberId) body.counsellorMemberId = form.counsellorMemberId;
  if (form.intake) body.intake = form.intake;
  if (form.levelSought) body.levelSought = form.levelSought;
  if (form.dateOfBirth) body.dateOfBirth = form.dateOfBirth;
  if (form.passportNumber.trim()) body.passportNumber = form.passportNumber.trim();
  return body;
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'You do not work in that branch, or the counsellor chosen is not active. Choose again.';
  }
  if (error instanceof ApiError && error.code === 'invalid_input') {
    return 'Some details are not in the expected form. Check them and try again.';
  }
  return failureSentence(error, 'Could not add the student. Check your connection and try again.');
}

function NewStudentForm({ role }: { role: Role }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<StudentForm>({
    fullName: '',
    phone: '',
    email: '',
    preferredLanguage: 'en',
    branchId: '',
    counsellorMemberId: null,
    intake: null,
    levelSought: '',
    dateOfBirth: '',
    dateOfBirthIncomplete: false,
    passportNumber: '',
  });
  const [fieldErrors, setFieldErrors] = useLiveErrors<StudentErrors>({}, errorsNow, [form]);
  const set = <Key extends keyof StudentForm>(key: Key, value: StudentForm[Key]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const create = useMutation({
    mutationFn: () => createStudent(bodyOf(form)),
    onSuccess: async (result) => {
      toast.success('Student added');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studentKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: homeKeys.dashboard() }),
      ]);
      await navigate({ to: '/students/$studentId', params: { studentId: result.studentId } });
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): StudentErrors {
    return validate(form);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    create.mutate();
  }

  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="New student"
        description="Most students start as an enquiry: convert the lead instead, and its history comes with it."
      />
      <form noValidate onSubmit={handleSubmit} className="grid gap-6">
        <div className="bg-card shadow-raised grid gap-6 rounded-lg p-4 sm:p-6">
          <FieldGroup title="Contact" description="As the student gave it.">
            <Field label="Full name" error={fieldErrors.fullName}>
              <Input
                placeholder={FIELD_EXAMPLES.nameAsOnPassport}
                autoComplete="off"
                value={form.fullName}
                onChange={(event) => set('fullName', event.target.value)}
              />
            </Field>
            <Field label="Phone" error={fieldErrors.phone}>
              <Input
                placeholder={FIELD_EXAMPLES.phone}
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={form.phone}
                onChange={(event) => set('phone', event.target.value)}
              />
            </Field>
            <Field label="Email" aside="Optional" error={fieldErrors.email}>
              <Input
                placeholder={FIELD_EXAMPLES.email}
                type="email"
                autoComplete="off"
                value={form.email}
                onChange={(event) => set('email', event.target.value)}
              />
            </Field>
            <Field label="Language for messages">
              <SegmentedControl
                value={form.preferredLanguage}
                onChange={(preferredLanguage) => set('preferredLanguage', preferredLanguage)}
                options={LANGUAGE_OPTIONS}
              />
            </Field>
          </FieldGroup>
          <FieldGroup title="Who works with them">
            <Field label="Branch" error={fieldErrors.branchId}>
              <BranchSelect
                value={form.branchId}
                onChange={(branchId) => set('branchId', branchId)}
              />
            </Field>
            {can(role, 'student.assign') ? (
              <Field label="Counsellor" aside="Optional" hint="Leave empty to choose later.">
                <MemberPicker
                  value={form.counsellorMemberId}
                  onChange={(counsellorMemberId) => set('counsellorMemberId', counsellorMemberId)}
                  roles={COUNSELLOR_ROLES}
                  noteMissingQualification
                  placeholder="No counsellor yet"
                  clearable
                />
              </Field>
            ) : null}
          </FieldGroup>
          <FieldGroup title="Study plans" description="Destination is Australia.">
            <Field label="Level of study" aside="Optional">
              <Select
                value={form.levelSought}
                onChange={(levelSought) => set('levelSought', levelSought)}
                options={optionsOf(STUDY_LEVELS, STUDY_LEVEL_LABELS)}
                placeholder="Not decided yet"
              />
            </Field>
            <Field label="Intake" aside="Optional">
              <IntakePicker
                value={form.intake}
                onChange={(intake) => set('intake', intake)}
                placeholder="Not decided yet"
              />
            </Field>
          </FieldGroup>
          <FieldGroup
            title="Identity"
            description="Optional now. Stored encrypted and shown masked; every view is recorded on the student’s timeline."
          >
            <DateOfBirthField
              label="Date of birth (AD)"
              value={form.dateOfBirth}
              onChange={(dateOfBirth, incomplete) =>
                setForm((previous) => ({
                  ...previous,
                  dateOfBirth,
                  dateOfBirthIncomplete: incomplete,
                }))
              }
              error={fieldErrors.dateOfBirth}
            />
            <Field label="Passport number" aside="Optional" error={fieldErrors.passportNumber}>
              <Input
                placeholder={FIELD_EXAMPLES.passportNumber}
                autoComplete="off"
                spellCheck={false}
                className="font-mono uppercase"
                value={form.passportNumber}
                onChange={(event) => set('passportNumber', event.target.value)}
              />
            </Field>
          </FieldGroup>
        </div>
        {create.isError ? <FormMessage>{failureMessage(create.error)}</FormMessage> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" asChild>
            <Link to="/students">Cancel</Link>
          </Button>
          <Button type="submit" pending={create.isPending}>
            {create.isPending ? 'Adding student' : 'Add student'}
          </Button>
        </div>
      </form>
    </Page>
  );
}
