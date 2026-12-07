import { type FeeIssuer } from '@aos/shared';
import { Button } from '@aos/ui';
import { Printer } from 'lucide-react';
import type { ReactNode } from 'react';

/** Opens the browser's print dialog. The shell hides itself when printing (`print:` classes in @aos/ui). */
export function PrintButton() {
  return (
    <Button onClick={() => window.print()}>
      <Printer aria-hidden="true" />
      Print
    </Button>
  );
}

const NOT_SET = 'Not set';

/** The organisation and office as printed, from the record; never today's settings. */
function IssuerBlock({ issuer }: { issuer: FeeIssuer }) {
  const legalName = issuer.legalName ?? issuer.name;
  return (
    <div className="grid gap-0.5 text-[13px]">
      <p className="text-base font-semibold">{legalName}</p>
      {legalName !== issuer.name ? <p>{`Trading as ${issuer.name}`}</p> : null}
      <p>{`Branch: ${issuer.branch.name}`}</p>
      <p>{`Licence number: ${issuer.licenceNumber ?? NOT_SET}`}</p>
      {issuer.vatNumber ? <p>{`VAT number (PAN): ${issuer.vatNumber}`}</p> : null}
    </div>
  );
}

/**
 * The paper shape of an invoice or receipt: issuer, title and number, the
 * body, and the line on how fees are received. A void record says so at the
 * top, with the reason, on screen and on paper.
 */
export function PrintableDocument({
  kind,
  number,
  issuer,
  facts,
  voidRecord,
  children,
}: {
  kind: 'Invoice' | 'Receipt';
  number: string;
  issuer: FeeIssuer;
  /** Date, student and the like, as label and value. */
  facts: readonly { label: string; value: string }[];
  voidRecord: { reason: string; on: string } | null;
  children: ReactNode;
}) {
  return (
    <article
      aria-label={`${kind} ${number}`}
      className="bg-card shadow-raised grid gap-6 rounded-lg p-4 sm:p-8 print:rounded-none print:p-0 print:shadow-none"
    >
      {voidRecord ? (
        <div
          role="note"
          className="border-destructive text-destructive grid gap-1 rounded-md border-2 px-4 py-3"
        >
          <p className="text-lg font-semibold tracking-wide uppercase">Void</p>
          <p className="text-[13px]">{`Voided ${voidRecord.on}. Reason: ${voidRecord.reason}`}</p>
        </div>
      ) : null}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <IssuerBlock issuer={issuer} />
        <div className="grid gap-0.5 text-right">
          <p className="text-xl font-semibold tracking-tight">{kind}</p>
          <p className="tabular text-[13px]">{number}</p>
        </div>
      </header>
      <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
        {facts.map((fact) => (
          <div key={fact.label} className="grid gap-0.5">
            <dt className="text-muted-foreground text-xs">{fact.label}</dt>
            <dd className="tabular break-words">{fact.value}</dd>
          </div>
        ))}
      </dl>
      {children}
      <p className="text-muted-foreground border-t pt-4 text-xs">
        Fees are received by bank or digital channel only. No cash is accepted.
      </p>
    </article>
  );
}
