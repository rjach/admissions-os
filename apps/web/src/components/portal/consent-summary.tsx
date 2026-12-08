import { can, type Role, type StudentPortalStatus } from '@aos/shared';
import { Badge, Button, DescriptionList, Section } from '@aos/ui';
import { Signature } from 'lucide-react';
import { useState } from 'react';
import { NoRecordsState } from '@/components/states';
import { formatDateTime } from '@/lib/format';
import { CONSENT_CHANNEL_LABELS, CONSENT_GIVER_LABELS } from '@/lib/portal-labels';
import { RecordConsentDialog } from './record-consent-dialog';

type Consent = NonNullable<StudentPortalStatus['consent']>;

const WHY_CONSENT =
  'Without a standing consent the file cannot move to Documents, and AI does not read the student’s documents.';

function tick(agreed: boolean) {
  return agreed ? 'Agreed' : <span className="text-muted-foreground font-normal">Not agreed</span>;
}

function consentFacts(consent: Consent, status: StudentPortalStatus) {
  const standing = consent.withdrawnAt === null;
  return [
    {
      label: 'Consent',
      value: (
        <Badge tone={standing ? 'success' : 'warning'} dot>
          {standing ? 'Given' : 'Withdrawn'}
        </Badge>
      ),
    },
    {
      label: 'Notice version',
      value:
        consent.noticeVersion === status.currentNoticeVersion
          ? consent.noticeVersion
          : `${consent.noticeVersion} (the current notice is ${status.currentNoticeVersion})`,
    },
    {
      label: 'Using their data to provide the service',
      value: tick(consent.servicePurposeAccepted),
    },
    { label: 'Sending their data abroad', value: tick(consent.crossBorderAccepted) },
    { label: 'AI reading of their documents', value: tick(consent.aiReadingAccepted) },
    { label: 'Given by', value: CONSENT_GIVER_LABELS[consent.givenBy] },
    { label: 'How', value: CONSENT_CHANNEL_LABELS[consent.channel] },
    {
      label: 'When',
      value: <span className="tabular">{formatDateTime(consent.acceptedAt)}</span>,
    },
    ...(consent.withdrawnAt
      ? [
          {
            label: 'Withdrawn',
            value: <span className="tabular">{formatDateTime(consent.withdrawnAt)}</span>,
          },
        ]
      : []),
  ];
}

/**
 * The student's latest consent record, and recording one given on paper. The
 * student gives or withdraws consent themselves in the portal.
 */
export function ConsentSummary({
  studentId,
  status,
  role,
}: {
  studentId: string;
  status: StudentPortalStatus;
  role: Role;
}) {
  const [recording, setRecording] = useState(false);
  const canRecord = can(role, 'consent.record');
  const recordButton = canRecord ? (
    <Button variant="secondary" size="sm" onClick={() => setRecording(true)}>
      <Signature aria-hidden="true" />
      Record paper consent
    </Button>
  ) : null;
  const { consent } = status;
  return (
    <Section
      title="Consent"
      description={
        status.hasCurrentConsent
          ? 'The latest consent the student or a guardian gave. The student can withdraw it in the portal.'
          : WHY_CONSENT
      }
      actions={consent ? recordButton : null}
    >
      {consent ? (
        <DescriptionList items={consentFacts(consent, status)} />
      ) : (
        <NoRecordsState
          title="No consent recorded"
          description="The student gives consent in the portal. If they or a guardian signed the consent form on paper, record it here."
          {...(recordButton ? { action: recordButton } : {})}
        />
      )}
      {recording ? (
        <RecordConsentDialog
          studentId={studentId}
          noticeVersion={status.currentNoticeVersion}
          onClose={() => setRecording(false)}
        />
      ) : null}
    </Section>
  );
}
