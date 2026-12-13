import {
  CourseCodeSchema,
  IntakeSchema,
  ShortTextSchema,
  type Application,
  type UpdateApplicationBody,
} from '@aos/shared';
import {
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
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { IntakePicker } from '@/components/pickers';
import { applicationFailureMessage, isGateRefusal } from '@/lib/application-errors';
import { createApplication, updateApplication } from '@/lib/applications-actions';
import { explainApplicationRefusal } from './application-refusal';
import { ProviderPicker, StudentPicker } from './record-pickers';
import { useApplicationRefresh } from './use-application-refresh';

interface CourseErrors {
  student?: string;
  provider?: string;
  courseName?: string;
  courseCode?: string;
  intake?: string;
}

const COURSE_NAME_ERROR = 'Write the course name as the provider writes it.';
const COURSE_CODE_ERROR = 'Use letters, digits, spaces and hyphens only.';

function courseErrors(course: { courseName: string; courseCode: string }): CourseErrors {
  const errors: CourseErrors = {};
  if (!ShortTextSchema.safeParse(course.courseName).success) errors.courseName = COURSE_NAME_ERROR;
  if (course.courseCode.trim() !== '' && !CourseCodeSchema.safeParse(course.courseCode).success) {
    errors.courseCode = COURSE_CODE_ERROR;
  }
  return errors;
}

function CourseFields({
  courseName,
  courseCode,
  intake,
  errors,
  onChange,
}: {
  courseName: string;
  courseCode: string;
  intake: string | null;
  errors: CourseErrors;
  onChange: (next: { courseName?: string; courseCode?: string; intake?: string | null }) => void;
}) {
  return (
    <>
      <Field label="Course" error={errors.courseName}>
        <Input
          placeholder="For example: Bachelor of Information Technology"
          autoComplete="off"
          value={courseName}
          onChange={(event) => onChange({ courseName: event.target.value })}
        />
      </Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Course code"
          hint="Optional. As the provider writes it."
          error={errors.courseCode}
        >
          <Input
            placeholder="For example: BIT01"
            autoComplete="off"
            value={courseCode}
            onChange={(event) => onChange({ courseCode: event.target.value })}
          />
        </Field>
        <Field label="Intake" error={errors.intake}>
          <IntakePicker value={intake} onChange={(next) => onChange({ intake: next })} />
        </Field>
      </div>
    </>
  );
}

/**
 * Starts an application in "Preparing". From a student's tab the student is
 * fixed; from the board the person picks one. The API checks the student's
 * stage, their signed agreement and file approval, and the provider gate;
 * a refusal is explained here with the way to each fix.
 */
export function NewApplicationDialog({
  student,
  onClose,
}: {
  /** The student, when started from their record. */
  student?: { id: string; fullName: string };
  onClose: () => void;
}) {
  const refresh = useApplicationRefresh();
  const navigate = useNavigate();
  const [studentId, setStudentId] = useState<string | null>(student?.id ?? null);
  const [studentName, setStudentName] = useState<string | null>(student?.fullName ?? null);
  const [providerId, setProviderId] = useState<string | null>(null);
  const [course, setCourse] = useState({
    courseName: '',
    courseCode: '',
    intake: null as string | null,
  });
  const [errors, setErrors] = useLiveErrors<CourseErrors>({}, errorsNow, [
    studentId,
    providerId,
    course,
  ]);
  const create = useMutation({
    mutationFn: (request: { studentId: string; providerId: string; intake: string }) =>
      createApplication(request.studentId, {
        providerId: request.providerId,
        courseName: course.courseName.trim(),
        intake: request.intake,
        ...(course.courseCode.trim() ? { courseCode: course.courseCode } : {}),
      }),
    onSuccess: async (result) => {
      toast.success('Application started');
      await refresh({ studentId: result.studentId });
      onClose();
      await navigate({
        to: '/applications/$applicationId',
        params: { applicationId: result.applicationId },
      });
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): CourseErrors {
    const next = courseErrors(course);
    if (!studentId) next.student = 'Choose the student.';
    if (!providerId) next.provider = 'Choose the provider.';
    if (!course.intake || !IntakeSchema.safeParse(course.intake).success) {
      next.intake = 'Choose the month the course starts.';
    }
    return next;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0 || !studentId || !providerId || !course.intake) return;
    create.mutate({ studentId, providerId, intake: course.intake });
  }

  const refusal =
    create.isError && isGateRefusal(create.error) && studentId && providerId
      ? explainApplicationRefusal({ studentId, providerId }, create.error)
      : null;

  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>New application</DialogTitle>
            <DialogDescription>
              One application is one course at one provider for one intake. It starts as preparing;
              you submit it yourself in the provider’s portal.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {student ? null : (
              <Field label="Student" error={errors.student}>
                <StudentPicker
                  value={studentId}
                  {...(studentName ? { selectedLabel: studentName } : {})}
                  onChange={(id, name) => {
                    setStudentId(id);
                    setStudentName(name);
                  }}
                />
              </Field>
            )}
            <Field label="Provider" error={errors.provider}>
              <ProviderPicker value={providerId} onChange={setProviderId} />
            </Field>
            <CourseFields
              {...course}
              errors={errors}
              onChange={(next) => setCourse((previous) => ({ ...previous, ...next }))}
            />
          </div>
          {refusal ? (
            <div role="alert" className="bg-muted grid gap-3 rounded-md p-3">
              <p className="text-[13px] font-medium">
                The application was not started. Each step below must be done first.
              </p>
              {refusal}
            </div>
          ) : create.isError ? (
            <FormMessage>
              {applicationFailureMessage(
                create.error,
                'Could not start the application. Try again.',
              )}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={create.isPending}>
              {create.isPending ? 'Starting' : 'Start application'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const REFERENCE_ERROR = 'Keep the reference short.';

/** Sends only what changed, as the API expects. `null` clears an optional field. */
function changesOf(
  application: Application,
  next: { courseName: string; courseCode: string; intake: string | null; reference: string },
): UpdateApplicationBody {
  const changes: UpdateApplicationBody = {};
  if (next.courseName.trim() !== application.courseName)
    changes.courseName = next.courseName.trim();
  const code = next.courseCode.trim() === '' ? null : next.courseCode.trim().toUpperCase();
  if (code !== application.courseCode) changes.courseCode = code;
  if (next.intake && next.intake !== application.intake) changes.intake = next.intake;
  const reference = next.reference.trim() === '' ? null : next.reference.trim();
  if (reference !== application.externalReference) changes.externalReference = reference;
  return changes;
}

/** Changes the course, the intake, or records the provider's own application ID. */
export function EditApplicationDialog({
  application,
  onClose,
}: {
  application: Application;
  onClose: () => void;
}) {
  const refresh = useApplicationRefresh();
  const [course, setCourse] = useState<{
    courseName: string;
    courseCode: string;
    intake: string | null;
  }>({
    courseName: application.courseName,
    courseCode: application.courseCode ?? '',
    intake: application.intake,
  });
  const [reference, setReference] = useState(application.externalReference ?? '');
  const [errors, setErrors] = useLiveErrors<CourseErrors & { reference?: string }>({}, errorsNow, [
    course,
    reference,
  ]);
  const save = useMutation({
    mutationFn: (changes: UpdateApplicationBody) => updateApplication(application.id, changes),
    onSuccess: async () => {
      toast.success('Application changed');
      await refresh({ applicationId: application.id, studentId: application.student.id });
      onClose();
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): CourseErrors & { reference?: string } {
    const next: CourseErrors & { reference?: string } = courseErrors(course);
    if (reference.trim() !== '' && !ShortTextSchema.safeParse(reference).success) {
      next.reference = REFERENCE_ERROR;
    }
    return next;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const changes = changesOf(application, { ...course, reference });
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    save.mutate(changes);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Edit application</DialogTitle>
            <DialogDescription>
              The provider stays the same. An application to another provider is a new application.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <CourseFields
              {...course}
              errors={errors}
              onChange={(next) => setCourse((previous) => ({ ...previous, ...next }))}
            />
            <Field
              label="Provider’s application ID"
              hint="Record it after you submit in the provider’s portal."
              error={errors.reference}
            >
              <Input
                placeholder="ID from the provider’s portal"
                autoComplete="off"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
              />
            </Field>
          </div>
          {save.isError ? (
            <FormMessage>
              {applicationFailureMessage(save.error, 'Could not save the changes. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={save.isPending}>
              {save.isPending ? 'Saving' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
