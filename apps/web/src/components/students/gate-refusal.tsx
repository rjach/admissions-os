import type { StudentStageGate } from '@aos/shared';
import { DialogClose } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { refusedGates } from '@/lib/document-errors';
import { GATE_LABELS } from '@/lib/document-labels';

function GateLink({ studentId, gate }: { studentId: string; gate: StudentStageGate }) {
  const className =
    'text-primary-ink inline-flex items-center gap-1 text-[13px] font-medium hover:underline';
  // Closing the dialog as the link is followed, so it does not stay open over the next screen.
  return (
    <DialogClose asChild>
      {gate === 'signed_agreement' ? (
        <Link to="/students/$studentId/agreement" params={{ studentId }} className={className}>
          Open the service agreement
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      ) : gate === 'current_consent' ? (
        <Link to="/students/$studentId/portal" params={{ studentId }} className={className}>
          Open portal and consent
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      ) : gate === 'coe_issued' ? (
        <Link to="/students/$studentId/applications" params={{ studentId }} className={className}>
          Open the applications
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      ) : (
        <Link to="/students/$studentId/documents" params={{ studentId }} className={className}>
          Open the documents
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      )}
    </DialogClose>
  );
}

/**
 * Explains a stage move the API refused because a gate is not passed: each
 * step still open, and where to complete it.
 *
 * @returns null when the failure was not a gate refusal
 */
export function explainGateRefusal(studentId: string, error: unknown) {
  const gates = refusedGates(error);
  if (gates.length === 0) return null;
  return (
    <ul className="grid gap-3">
      {gates.map((gate) => (
        <li key={gate} className="grid gap-1">
          <span className="text-[13px]">{GATE_LABELS[gate]}</span>
          <GateLink studentId={studentId} gate={gate} />
        </li>
      ))}
    </ul>
  );
}
