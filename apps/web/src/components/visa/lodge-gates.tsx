import { type VisaLodgeGate } from '@aos/shared';
import { DialogClose } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { refusedLodgeGates } from '@/lib/visa-errors';
import { VISA_LODGE_GATE_TEXT } from '@/lib/visa-labels';

const LINK_CLASS =
  'text-primary-ink inline-flex items-center gap-1 text-[13px] font-medium hover:underline';

/**
 * Each closed ready-to-lodge gate in words, with what a named person does to
 * open it. Every step but file approval is done on the case page itself.
 */
export function LodgeGateList({
  gates,
  studentId,
  inDialog = false,
}: {
  gates: readonly VisaLodgeGate[];
  studentId: string;
  /** Closes the surrounding dialog when the link is followed. */
  inDialog?: boolean;
}) {
  const documentsLink = (
    <Link to="/students/$studentId/documents" params={{ studentId }} className={LINK_CLASS}>
      Open the documents
      <ArrowRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
  return (
    <ul className="grid gap-3">
      {gates.map((gate) => (
        <li key={gate} className="grid gap-0.5">
          <span className="text-[13px] font-medium">{VISA_LODGE_GATE_TEXT[gate].problem}</span>
          <span className="text-muted-foreground text-[13px]">
            {VISA_LODGE_GATE_TEXT[gate].fix}
          </span>
          {gate === 'file_approval_missing' ? (
            inDialog ? (
              <DialogClose asChild>{documentsLink}</DialogClose>
            ) : (
              documentsLink
            )
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * Explains a move to ready to lodge that the API refused: each gate still
 * closed. Rendered inside the stage menu's dialog.
 *
 * @returns null when the failure was not a lodge gate refusal
 */
export function explainVisaRefusal(studentId: string, error: unknown) {
  const gates = refusedLodgeGates(error);
  if (gates.length === 0) return null;
  return <LodgeGateList gates={gates} studentId={studentId} inDialog />;
}
