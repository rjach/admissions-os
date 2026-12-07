import { can, type Role, type VisaCase } from '@aos/shared';
import {
  Button,
  DescriptionList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  formatIsoDate,
  Section,
} from '@aos/ui';
import { ChevronDown, PencilLine } from 'lucide-react';
import { useState } from 'react';
import { revealHealthExamination, revealRefusal } from '@/lib/visa-actions';
import { REFUSAL_CATEGORY_LABELS } from '@/lib/visa-labels';
import { SealedValue } from './sealed-value';
import { VisaRecordDialog, type VisaRecord } from './visa-record-dialog';

const NOT_RECORDED = 'Not recorded';

const RECORD_MENU: { record: VisaRecord; label: string }[] = [
  { record: 'coe', label: 'CoE' },
  { record: 'oshc', label: 'OSHC' },
  { record: 'healthExamination', label: 'Health examination' },
  { record: 'biometrics', label: 'Biometrics' },
];

function range(starts: string, ends: string): string {
  return `${formatIsoDate(starts)} to ${formatIsoDate(ends)}`;
}

/**
 * The case's records (`docs/03-workflows.md`, steps 8 and 9): CoE, OSHC,
 * health examination, biometrics, lodgement and the decision. The health
 * examination and a refusal are sealed and shown only through a logged reveal.
 */
export function KeyDates({
  visaCase,
  role,
  isOpen,
}: {
  visaCase: VisaCase;
  role: Role;
  isOpen: boolean;
}) {
  const [recording, setRecording] = useState<VisaRecord | null>(null);
  const canReveal = can(role, 'visa.reveal_sensitive');
  const actions =
    isOpen && can(role, 'visa.update') ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm">
            <PencilLine aria-hidden="true" />
            Record
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {RECORD_MENU.map((entry) => (
            <DropdownMenuItem key={entry.record} onSelect={() => setRecording(entry.record)}>
              {entry.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null;

  return (
    <Section title="Key dates" actions={actions}>
      <DescriptionList items={itemsOf(visaCase, canReveal)} />
      {recording ? (
        <VisaRecordDialog
          visaCase={visaCase}
          record={recording}
          onClose={() => setRecording(null)}
        />
      ) : null}
    </Section>
  );
}

function itemsOf(visaCase: VisaCase, canReveal: boolean) {
  const { coe, oshc, lodgement, furtherInformation, grant } = visaCase;
  const items = [
    { label: 'CoE number', value: coe?.number ?? NOT_RECORDED },
    {
      label: 'Course dates',
      value: coe ? range(coe.courseStartsOn, coe.courseEndsOn) : NOT_RECORDED,
    },
    { label: 'OSHC insurer', value: oshc?.providerName ?? NOT_RECORDED },
    { label: 'OSHC policy', value: oshc ? range(oshc.startsOn, oshc.endsOn) : NOT_RECORDED },
    {
      label: 'Health examination',
      value: (
        <SealedValue
          label="health examination"
          isSet={visaCase.healthExamination.isSet}
          canReveal={canReveal}
          reveal={() => revealHealthExamination(visaCase.id)}
          render={(revealed) =>
            revealed.healthExamination
              ? `${formatIsoDate(revealed.healthExamination.examinedOn)}, reference ${revealed.healthExamination.reference}`
              : NOT_RECORDED
          }
        />
      ),
    },
    {
      label: 'Biometrics',
      value: visaCase.biometricsOn ? formatIsoDate(visaCase.biometricsOn) : NOT_RECORDED,
    },
    {
      label: 'Lodgement',
      value: lodgement
        ? `${formatIsoDate(lodgement.lodgedOn)}, reference ${lodgement.reference}`
        : NOT_RECORDED,
    },
  ];
  if (furtherInformation) {
    items.push({
      label: 'Further information due',
      value: formatIsoDate(furtherInformation.dueOn),
    });
  }
  if (grant) {
    items.push(
      { label: 'Granted on', value: formatIsoDate(grant.grantedOn) },
      { label: 'Visa expires on', value: formatIsoDate(grant.visaExpiresOn) },
      { label: 'Conditions', value: grant.conditions ?? NOT_RECORDED },
    );
  }
  if (visaCase.refusal.isSet) {
    items.push({
      label: 'Refusal',
      value: (
        <SealedValue
          label="refusal decision"
          isSet
          canReveal={canReveal}
          reveal={() => revealRefusal(visaCase.id)}
          render={(revealed) =>
            revealed.refusal
              ? `Decided ${formatIsoDate(revealed.refusal.decidedOn)}. Categories: ${revealed.refusal.categories.map((category) => REFUSAL_CATEGORY_LABELS[category]).join(', ')}.`
              : NOT_RECORDED
          }
        />
      ),
    });
  }
  return items;
}
