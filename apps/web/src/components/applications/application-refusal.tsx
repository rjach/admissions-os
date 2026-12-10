import { type ProviderGate } from '@aos/shared';
import { DialogClose } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { explainGateRefusal } from '@/components/students/gate-refusal';
import { refusedForStudentStage, refusedProviderGates } from '@/lib/application-errors';
import { PROVIDER_GATE_TEXT } from '@/lib/application-labels';
import { NOC_RULE_CODE, refusedForNoc } from '@/lib/visa-errors';

const LINK_CLASS =
  'text-primary-ink inline-flex items-center gap-1 text-[13px] font-medium hover:underline';

/** Each closed provider gate in words, with its fix and a link to the provider. */
export function ProviderGateList({
  gates,
  providerId,
  inDialog = false,
  showLink = true,
}: {
  gates: readonly ProviderGate[];
  providerId: string;
  /** Closes the surrounding dialog when the link is followed. */
  inDialog?: boolean;
  /** Off on the provider's own page. */
  showLink?: boolean;
}) {
  const link = (
    <Link to="/providers/$providerId" params={{ providerId }} className={LINK_CLASS}>
      Open the provider
      <ArrowRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
  return (
    <ul className="grid gap-3">
      {gates.map((gate) => (
        <li key={gate} className="grid gap-0.5">
          <span className="text-[13px] font-medium">{PROVIDER_GATE_TEXT[gate].problem}</span>
          <span className="text-muted-foreground text-[13px]">{PROVIDER_GATE_TEXT[gate].fix}</span>
        </li>
      ))}
      {showLink ? <li>{inDialog ? <DialogClose asChild>{link}</DialogClose> : link}</li> : null}
    </ul>
  );
}

function StudentStageRefusal({ studentId }: { studentId: string }) {
  return (
    <div className="grid gap-1">
      <span className="text-[13px]">
        A new application can be started only when the student is at the applications or enrolment
        stage.
      </span>
      <DialogClose asChild>
        <Link to="/students/$studentId" params={{ studentId }} className={LINK_CLASS}>
          Open the student
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </DialogClose>
    </div>
  );
}

/** The NOC gate (`np.noc-before-payment`): the deposit goes by bank only after the NOC is issued. */
export function NocGateRefusal() {
  return (
    <div className="grid gap-0.5">
      <span className="text-[13px] font-medium">
        The deposit can be recorded only after an issued NOC is recorded on this application.
      </span>
      <span className="text-muted-foreground text-[13px]">
        Record the NOC as issued, with its number and date, in the NOC section of this application.
      </span>
      <span className="text-faint-foreground text-xs">{`Rule ${NOC_RULE_CODE}`}</span>
    </div>
  );
}

/**
 * Explains a create or stage move the API refused because a step is not
 * done: the student's stage, the student's gates (signed agreement, file
 * approval), the provider's gates or the NOC gate. Rendered inside a dialog.
 *
 * @returns null when the failure was not a gate refusal
 */
export function explainApplicationRefusal(
  refs: { studentId: string; providerId: string },
  error: unknown,
) {
  const providerGates = refusedProviderGates(error);
  const studentStage = refusedForStudentStage(error);
  const studentGates = explainGateRefusal(refs.studentId, error);
  const noc = refusedForNoc(error);
  if (providerGates.length === 0 && !studentStage && !studentGates && !noc) return null;
  return (
    <div className="grid gap-4">
      {noc ? <NocGateRefusal /> : null}
      {studentStage ? <StudentStageRefusal studentId={refs.studentId} /> : null}
      {studentGates}
      {providerGates.length > 0 ? (
        <ProviderGateList gates={providerGates} providerId={refs.providerId} inDialog />
      ) : null}
    </div>
  );
}
