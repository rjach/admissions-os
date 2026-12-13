import { CONSENT_GIVEN_BY_PATH, PersonNameSchema, type CONSENT_GIVERS } from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Button,
  CheckboxGroup,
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
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { ApiError } from '@/lib/api-client';
import { portalKeys } from '@/lib/portal-api';
import { recordPaperConsent } from '@/lib/portal-actions';
import { studentKeys } from '@/lib/students-api';
import { failureSentence } from '@/lib/restricted-errors';

type Giver = (typeof CONSENT_GIVERS)[number];
type Tick = 'service' | 'abroad' | 'ai';

const TICK_OPTIONS = [
  {
    value: 'service',
    label: 'Using their data to provide the service',
    description: 'Required. The consultancy cannot work on the file without it.',
  },
  {
    value: 'abroad',
    label: 'Sending their data abroad',
    description: 'Required, and a separate tick on the form: data goes to the destination country.',
  },
  {
    value: 'ai',
    label: 'AI reading of their documents and WhatsApp messages',
    description: 'Optional. Leave it unticked if the form does not have it ticked.',
  },
] as const;

const GIVER_OPTIONS = [
  { value: 'student', label: 'The student (18 or older)' },
  { value: 'guardian', label: 'Parent or guardian' },
] as const;

interface ConsentErrors {
  ticks?: string;
  guardianName?: string;
}

function failureText(error: unknown): string {
  if (
    error instanceof ApiError &&
    error.issues?.some((issue) => issue.path === CONSENT_GIVEN_BY_PATH)
  ) {
    return 'The student is under 18 by the date of birth on their record. A parent or guardian must sign the form. Choose Parent or guardian and enter their name.';
  }
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'The consent notice changed while you were recording. Check the version on the paper form and try again.';
  }
  return failureSentence(error, 'Could not record the consent. Try again.');
}

/**
 * Records a consent the student or a guardian gave on a paper form. The ticks
 * are copied from the form as ticked; the paper stays in the student's file at
 * the office.
 */
export function RecordConsentDialog({
  studentId,
  noticeVersion,
  onClose,
}: {
  studentId: string;
  /** The notice in force. The API refuses any other version. */
  noticeVersion: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [ticks, setTicks] = useState<Tick[]>([]);
  const [givenBy, setGivenBy] = useState<Giver>('student');
  const [guardianName, setGuardianName] = useState('');
  const [errors, setErrors] = useLiveErrors<ConsentErrors>({}, errorsNow, [
    ticks,
    givenBy,
    guardianName,
  ]);
  const record = useMutation({
    mutationFn: () =>
      recordPaperConsent(studentId, {
        noticeVersion,
        servicePurposeAccepted: true,
        crossBorderAccepted: true,
        aiReadingAccepted: ticks.includes('ai'),
        givenBy,
        ...(givenBy === 'guardian' ? { guardianName: guardianName.trim() } : {}),
      }),
    onSuccess: async () => {
      toast.success('Consent recorded');
      await Promise.all(
        [portalKeys.status(studentId), studentKeys.timeline(studentId)].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      onClose();
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.code === 'conflict') {
        await queryClient.invalidateQueries({ queryKey: portalKeys.status(studentId) });
      }
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): ConsentErrors {
    const next: ConsentErrors = {};
    if (!ticks.includes('service') || !ticks.includes('abroad')) {
      next.ticks =
        'Both required ticks must be on the paper form. Without them, consent is not given.';
    }
    if (givenBy === 'guardian' && !PersonNameSchema.safeParse(guardianName).success) {
      next.guardianName = 'Write the guardian’s name as it is on the form.';
    }
    return next;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (next.ticks || next.guardianName) return;
    record.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !record.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Record paper consent</DialogTitle>
            <DialogDescription>
              {`Copy the ticks from the signed form exactly. The form must be notice version ${noticeVersion}. Keep the paper in the student’s file at your office.`}
            </DialogDescription>
          </DialogHeader>
          <CheckboxGroup
            legend="Ticked on the form"
            options={TICK_OPTIONS}
            value={ticks}
            onChange={setTicks}
            error={errors.ticks}
          />
          <div className="grid gap-2">
            <span aria-hidden="true" className="text-[13px] leading-none font-medium">
              Signed by
            </span>
            <SegmentedControl
              aria-label="Signed by"
              value={givenBy}
              onChange={setGivenBy}
              options={GIVER_OPTIONS}
            />
          </div>
          {givenBy === 'guardian' ? (
            <Field
              label="Guardian’s name"
              hint="As written on the form."
              error={errors.guardianName}
            >
              <Input
                placeholder={FIELD_EXAMPLES.personName}
                autoComplete="off"
                value={guardianName}
                onChange={(event) => setGuardianName(event.target.value)}
              />
            </Field>
          ) : null}
          {record.isError ? <FormMessage>{failureText(record.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={record.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={record.isPending}>
              {record.isPending ? 'Recording' : 'Record consent'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
