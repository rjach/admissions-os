import type { PortalProfile } from '@aos/shared';
import { Button, FormMessage, useLiveErrors } from '@aos/ui';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { FormError, failedWith } from '@/components/form-error';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { ProfileListEditor, type ListField } from '@/components/profile-list';
import { t } from '@/i18n/t';
import { ApiError } from '@/lib/api-client';
import { portalChanges, portalKeys, profileQuery } from '@/lib/portal-api';
import {
  checkDraft,
  issueWords,
  toDraft,
  type IssueWords,
  type ProfileDraft,
  type ProfileList,
} from '@/lib/profile-draft';

const FIELDS: Record<ProfileList, readonly ListField[]> = {
  sponsors: [
    { name: 'name', label: 'profile.sponsors.name', kind: 'text' },
    { name: 'relationship', label: 'profile.sponsors.relationship', kind: 'text' },
    { name: 'phone', label: 'profile.sponsors.phone', kind: 'text' },
  ],
  education: [
    { name: 'level', label: 'profile.education.level', kind: 'text' },
    { name: 'institution', label: 'profile.education.institution', kind: 'text' },
    {
      name: 'yearCompleted',
      label: 'profile.education.yearCompleted',
      kind: 'year',
      hint: 'profile.education.yearCompleted.hint',
      optional: true,
    },
    { name: 'result', label: 'profile.education.result', kind: 'text', optional: true },
  ],
  work: [
    { name: 'employer', label: 'profile.work.employer', kind: 'text' },
    { name: 'role', label: 'profile.work.role', kind: 'text' },
    { name: 'from', label: 'profile.work.from', kind: 'month', hint: 'profile.work.month.hint' },
    {
      name: 'to',
      label: 'profile.work.to',
      kind: 'month',
      hint: 'profile.work.to.hint',
      optional: true,
    },
  ],
  tests: [
    { name: 'testName', label: 'profile.tests.testName', kind: 'text' },
    { name: 'takenOn', label: 'profile.tests.takenOn', kind: 'date' },
    { name: 'score', label: 'profile.tests.score', kind: 'text' },
  ],
  travel: [
    { name: 'country', label: 'profile.travel.country', kind: 'text' },
    { name: 'purpose', label: 'profile.travel.purpose', kind: 'text' },
    { name: 'year', label: 'profile.travel.year', kind: 'year' },
  ],
  visaHistory: [
    { name: 'country', label: 'profile.visaHistory.country', kind: 'text' },
    { name: 'visaType', label: 'profile.visaHistory.visaType', kind: 'text' },
    { name: 'year', label: 'profile.visaHistory.year', kind: 'year' },
    { name: 'outcome', label: 'profile.visaHistory.outcome', kind: 'outcome' },
    { name: 'refusalNote', label: 'profile.visaHistory.refusalNote', kind: 'refusalNote' },
  ],
};

const LISTS = [
  ['sponsors', 'profile.sponsors', 'profile.sponsors.description'],
  ['education', 'profile.education', 'profile.education.description'],
  ['work', 'profile.work', 'profile.work.description'],
  ['tests', 'profile.tests', 'profile.tests.description'],
  ['travel', 'profile.travel', 'profile.travel.description'],
  ['visaHistory', 'profile.visaHistory', 'profile.visaHistory.description'],
] as const;

const BODY_PREFIX = 'body.';

/** The API's refused fields, keyed like the form's own: `work.0.to`. */
function serverIssues(error: unknown): Record<string, IssueWords> {
  if (!(error instanceof ApiError) || error.code !== 'invalid_input') return {};
  const issues: Record<string, IssueWords> = {};
  for (const issue of error.issues ?? []) {
    const path = issue.path.startsWith(BODY_PREFIX)
      ? issue.path.slice(BODY_PREFIX.length)
      : issue.path;
    issues[path] = issueWords(path.split('.'), 'invalid');
  }
  return issues;
}

/**
 * `/profile`: contact details to read, and the lists the student fills in
 * themselves, saved together. A save that meets a newer save from elsewhere
 * reloads the latest version and asks the student to make their change again.
 */
export function ProfileScreen() {
  const queryClient = useQueryClient();
  const { data: profile } = useSuspenseQuery(profileQuery);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: portalChanges.saveProfile,
    onMutate: () => setSaved(false),
    onSuccess: async () => {
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: portalKeys.profile });
    },
    onError: async (error) => {
      if (failedWith(error, 'conflict')) {
        await queryClient.invalidateQueries({ queryKey: portalKeys.profile });
      }
    },
  });

  return (
    <PortalPage title={t('profile.title')} description={t('profile.description')}>
      <ContactBlock contact={profile.contact} />
      {/* A new version from the server starts a fresh draft: after a save or a conflict. */}
      <ProfileForm
        key={profile.updatedAt ?? 'never-saved'}
        profile={profile}
        onSave={(body) => save.mutate(body)}
        pending={save.isPending}
        error={save.error}
        saved={saved}
      />
    </PortalPage>
  );
}

function ContactBlock({ contact }: { contact: PortalProfile['contact'] }) {
  const masked = (isSet: boolean) =>
    isSet ? t('profile.contact.recorded') : t('profile.contact.notRecorded');
  const rows = [
    [t('profile.contact.fullName'), contact.fullName],
    [t('profile.contact.phone'), contact.phone],
    [t('profile.contact.email'), contact.email ?? t('profile.contact.none')],
    [t('profile.contact.language'), t(`language.${contact.preferredLanguage}`)],
    [t('profile.contact.dateOfBirth'), masked(contact.dateOfBirth.isSet)],
    [t('profile.contact.passport'), masked(contact.passportNumber.isSet)],
  ] as const;
  return (
    <PortalSection title={t('profile.contact')} description={t('profile.contact.note')}>
      <dl className="divide-y">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="grid grid-cols-[minmax(7rem,40%)_minmax(0,1fr)] gap-3 px-4 py-2.5"
          >
            <dt className="text-muted-foreground text-[13px]">{label}</dt>
            <dd className="min-w-0 text-[13px] font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </PortalSection>
  );
}

function ProfileForm({
  profile,
  onSave,
  pending,
  error,
  saved,
}: {
  profile: PortalProfile;
  onSave: (body: Parameters<typeof portalChanges.saveProfile>[0]) => void;
  pending: boolean;
  error: unknown;
  saved: boolean;
}) {
  // The form's own draft, started from the saved profile and sent back whole on save.
  const [draft, setDraft] = useState<ProfileDraft>(() => toDraft(profile));
  const [errors, setErrors] = useLiveErrors<Record<string, IssueWords>>({}, errorsNow, [draft]);
  const shownErrors = { ...serverIssues(error), ...errors };

  /** The form's checks on what is on screen now. */
  function errorsNow(): Record<string, IssueWords> {
    const check = checkDraft(draft);
    return check.ok ? {} : check.errors;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = checkDraft(draft);
    setErrors(errorsNow());
    if (check.ok) onSave(check.body);
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-8">
      {LISTS.map(([list, title, description]) => (
        <ProfileListEditor
          key={list}
          list={list}
          title={title}
          description={description}
          fields={FIELDS[list]}
          rows={draft[list]}
          errors={shownErrors}
          onChange={(rows) => setDraft((current) => ({ ...current, [list]: rows }))}
        />
      ))}
      <div className="bg-background/95 sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 grid gap-3 border-t py-3 md:bottom-0">
        {Object.keys(errors).length > 0 ? <FormMessage>{t('profile.invalid')}</FormMessage> : null}
        {failedWith(error, 'conflict') ? (
          <FormMessage>{t('profile.conflict')}</FormMessage>
        ) : failedWith(error, 'invalid_input') ? (
          <FormMessage>{t('profile.invalid')}</FormMessage>
        ) : (
          <FormError error={error} />
        )}
        {saved && !error ? <FormMessage tone="success">{t('profile.saved')}</FormMessage> : null}
        <Button type="submit" size="lg" pending={pending}>
          {pending ? t('profile.saving') : t('profile.save')}
        </Button>
      </div>
    </form>
  );
}
