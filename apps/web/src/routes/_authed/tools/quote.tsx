import { can, lineVatMinor } from '@aos/shared';
import { Button, Checkbox, DatePicker, Page, PageHeader, Section } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { FeeStudentPicker } from '@/components/fees/fee-student-picker';
import { FormPageSkeleton, PageNoAccess } from '@/components/page-states';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import { PackNotice, SourcesSection } from '@/components/tools/tool-parts';
import { schedulePickerQueryOptions, vatTermsQueryOptions } from '@/lib/fees-api';
import { formatMoney, parseMoneyToMinor } from '@/lib/money';
import { toolReferenceQueryOptions } from '@/lib/tools-api';

export const Route = createFileRoute('/_authed/tools/quote')({ component: QuoteScreen });

function amount(text: string): number | null {
  const parsed = parseMoneyToMinor(text);
  return parsed.ok ? parsed.minor : null;
}

function QuoteScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const organisationName = Route.useRouteContext({
    select: (context) => context.session.organisation.name,
  });
  const allowed = can(role, 'tool.read') && can(role, 'invoice.issue');
  const schedule = useQuery({ ...schedulePickerQueryOptions, enabled: allowed });
  const vat = useQuery({ ...vatTermsQueryOptions, enabled: allowed });
  const reference = useQuery({ ...toolReferenceQueryOptions(), enabled: allowed });
  const [student, setStudent] = useState<{ id: string; fullName: string } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [rate, setRate] = useState('');
  const [rateSource, setRateSource] = useState('');
  const [rateCheckedOn, setRateCheckedOn] = useState('');
  const [insurance, setInsurance] = useState('');
  const [medical, setMedical] = useState('');
  const [includeVisa, setIncludeVisa] = useState(false);
  const [visaAdults, setVisaAdults] = useState(0);
  const [visaChildren, setVisaChildren] = useState(0);
  const [visaOnshore, setVisaOnshore] = useState(false);
  const [includeNoc, setIncludeNoc] = useState(false);
  const crumbs = toolCrumbs('Quote builder');
  if (!allowed) return <PageNoAccess crumbs={crumbs} />;
  if (schedule.isError || vat.isError || reference.isError)
    return (
      <Page crumbs={crumbs}>
        <p>Could not load the fee schedule or reference figures. Reload to try again.</p>
      </Page>
    );
  if (!schedule.data || !vat.data || !reference.data)
    return <FormPageSkeleton crumbs={crumbs} label="Loading quote data" />;

  const services = schedule.data.items.filter((item) => selected.includes(item.id));
  const vatRate = vat.data.rateBasisPoints ?? 0;
  const serviceSubtotal = services.reduce((sum, item) => sum + item.amountMinor, 0);
  const serviceVat = services.reduce(
    (sum, item) => sum + (item.vatApplies ? lineVatMinor(item.amountMinor, vatRate) : 0),
    0,
  );
  const visaFees = reference.data.visaCharge;
  const visaAud =
    visaFees.fee && visaFees.adultFee && visaFees.childFee
      ? visaFees.fee.amountMinor +
        visaAdults * visaFees.adultFee.amountMinor +
        visaChildren * visaFees.childFee.amountMinor +
        (visaOnshore
          ? (1 + visaAdults + visaChildren) * (visaFees.onshoreFee?.amountMinor ?? 0)
          : 0)
      : null;
  const rateMinor = amount(rate);
  const calculatedVisaNpr =
    includeVisa && visaAud !== null && rateMinor !== null
      ? (BigInt(visaAud) * BigInt(rateMinor) + 50n) / 100n
      : 0n;
  const visaNpr =
    calculatedVisaNpr <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(calculatedVisaNpr) : null;
  const nocNpr = includeNoc ? (reference.data.noc.fee?.amountMinor ?? 0) : 0;
  const insuranceNpr = insurance ? amount(insurance) : 0;
  const medicalNpr = medical ? amount(medical) : 0;
  const thirdParty = (visaNpr ?? 0) + nocNpr + (insuranceNpr ?? 0) + (medicalNpr ?? 0);
  const total = serviceSubtotal + serviceVat + thirdParty;
  const totalSafe = Number.isSafeInteger(total) && total >= 0;
  const valid = Boolean(
    student &&
    services.length &&
    totalSafe &&
    visaNpr !== null &&
    insuranceNpr !== null &&
    medicalNpr !== null &&
    (!includeVisa ||
      (visaAud !== null &&
        rateMinor !== null &&
        rateMinor > 0 &&
        rateSource.trim().length > 0 &&
        rateCheckedOn.length > 0 &&
        rateCheckedOn <= new Date().toISOString().slice(0, 10))) &&
    (!includeNoc || reference.data.noc.fee),
  );

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Quote builder"
        description="Prepare a draft from your published fee schedule. Save as PDF from the browser print dialog."
        actions={
          <Button disabled={!valid} onClick={() => window.print()}>
            Print or save PDF
          </Button>
        }
      />
      <div className="grid gap-6 print:hidden">
        <PackNotice pack={reference.data.visaCharge.pack} />
        <PackNotice pack={reference.data.noc.pack} />
        <Section title="Student and services">
          <div className="grid gap-4 p-5">
            <label className="text-sm">
              Student
              <FeeStudentPicker
                value={student?.id ?? null}
                selectedLabel={student?.fullName ?? null}
                onChange={setStudent}
              />
            </label>
            {schedule.data.items.length ? (
              schedule.data.items.map((item) => (
                <label key={item.id} className="flex gap-2 text-sm">
                  <Checkbox
                    checked={selected.includes(item.id)}
                    onCheckedChange={(checked) =>
                      setSelected((before) =>
                        checked === true
                          ? [...before, item.id]
                          : before.filter((id) => id !== item.id),
                      )
                    }
                  />
                  {item.name} · {formatMoney(item.amountMinor, 'NPR')}
                </label>
              ))
            ) : (
              <p>No published fees are active.</p>
            )}
          </div>
        </Section>
        <Section title="Third-party costs">
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <label className="text-sm">
              <Checkbox
                checked={includeVisa}
                onCheckedChange={(checked) => setIncludeVisa(checked === true)}
              />{' '}
              Student visa charge {visaAud === null ? '(unavailable)' : formatMoney(visaAud, 'AUD')}
            </label>
            <label className="text-sm">
              Exchange rate: NPR per AUD
              <input
                className="border rounded-md w-full p-2 mt-1"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                placeholder="Enter sourced rate"
                inputMode="decimal"
              />
            </label>
            <label className="text-sm">
              Exchange rate source
              <input
                className="border rounded-md w-full p-2 mt-1"
                value={rateSource}
                onChange={(event) => setRateSource(event.target.value)}
                placeholder="Bank or published rate source"
              />
            </label>
            <label className="text-sm">
              Exchange rate checked on
              <DatePicker
                value={rateCheckedOn}
                max={new Date().toISOString().slice(0, 10)}
                onChange={setRateCheckedOn}
              />
            </label>
            {includeVisa && (
              <>
                <label className="text-sm">
                  Additional adults
                  <input
                    type="number"
                    min="0"
                    max="20"
                    className="border rounded-md w-full p-2 mt-1"
                    value={visaAdults}
                    onChange={(event) =>
                      setVisaAdults(
                        Math.min(20, Math.max(0, Math.floor(Number(event.target.value) || 0))),
                      )
                    }
                  />
                </label>
                <label className="text-sm">
                  Children under 18
                  <input
                    type="number"
                    min="0"
                    max="20"
                    className="border rounded-md w-full p-2 mt-1"
                    value={visaChildren}
                    onChange={(event) =>
                      setVisaChildren(
                        Math.min(20, Math.max(0, Math.floor(Number(event.target.value) || 0))),
                      )
                    }
                  />
                </label>
                {(visaAdults > 0 || visaChildren > 0) && (
                  <p className="text-muted-foreground text-sm sm:col-span-2">
                    Check the published family inclusion exceptions before quoting charges for
                    additional applicants.
                  </p>
                )}
                {visaFees.onshoreFee && (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={visaOnshore}
                      onCheckedChange={(checked) => setVisaOnshore(checked === true)}
                    />
                    Apply onshore charge after checking exemptions
                  </label>
                )}
              </>
            )}
            <label className="text-sm">
              <Checkbox
                checked={includeNoc}
                onCheckedChange={(checked) => setIncludeNoc(checked === true)}
              />{' '}
              NOC fee{' '}
              {reference.data.noc.fee
                ? formatMoney(reference.data.noc.fee.amountMinor, 'NPR')
                : '(unavailable)'}
            </label>
            <label className="text-sm">
              Health cover (NPR)
              <input
                className="border rounded-md w-full p-2 mt-1"
                value={insurance}
                onChange={(event) => setInsurance(event.target.value)}
                placeholder="0.00"
                inputMode="decimal"
              />
            </label>
            <label className="text-sm">
              Medical (NPR)
              <input
                className="border rounded-md w-full p-2 mt-1"
                value={medical}
                onChange={(event) => setMedical(event.target.value)}
                placeholder="0.00"
                inputMode="decimal"
              />
            </label>
          </div>
        </Section>
      </div>
      <article
        aria-label="Draft fee quote"
        className="bg-card rounded-lg p-6 mt-6 print:mt-0 print:p-0"
      >
        <h2 className="text-xl font-semibold">Draft fee quote</h2>
        <p className="text-sm mt-2">{organisationName}</p>
        <p className="text-sm mt-2">Student: {student?.fullName ?? 'Choose a student'}</p>
        <p className="text-sm">Prepared: {new Date().toLocaleDateString('en-CA')}</p>
        {includeVisa && (
          <p className="text-xs mt-2">
            Australia pack {visaFees.pack.version} ({visaFees.pack.status}); visa charge read{' '}
            {visaFees.fee?.retrievedOn ?? 'unavailable'}, pack review due {visaFees.pack.nextReview}
            .
          </p>
        )}
        {includeNoc && (
          <p className="text-xs mt-1">
            Nepal pack {reference.data.noc.pack.version} ({reference.data.noc.pack.status}); NOC fee
            read {reference.data.noc.fee?.retrievedOn ?? 'unavailable'}, pack review due{' '}
            {reference.data.noc.pack.nextReview}.
          </p>
        )}
        <div className="mt-5 grid gap-2 text-sm">
          {services.map((item) => (
            <p key={item.id} className="flex justify-between gap-4">
              <span>{item.name}</span>
              <span>{formatMoney(item.amountMinor, 'NPR')}</span>
            </p>
          ))}
          <p className="flex justify-between gap-4">
            <span>
              VAT on applicable service fees {vatRate ? `(${vatRate / 100}%)` : '(not applied)'}
            </span>
            <span>{formatMoney(serviceVat, 'NPR')}</span>
          </p>
          {includeVisa && (
            <p className="flex justify-between gap-4">
              <span>
                Visa charge ({visaAud === null ? 'unavailable' : formatMoney(visaAud, 'AUD')}, at
                NPR {rate}/AUD)
              </span>
              <span>{visaNpr === null ? 'Invalid rate' : formatMoney(visaNpr, 'NPR')}</span>
            </p>
          )}
          {includeNoc && (
            <p className="flex justify-between gap-4">
              <span>NOC fee</span>
              <span>{formatMoney(nocNpr, 'NPR')}</span>
            </p>
          )}
          {includeVisa && (
            <p className="text-xs">
              Exchange rate source: {rateSource}; checked {rateCheckedOn || 'not entered'}.
            </p>
          )}
          {(insuranceNpr ?? 0) > 0 && (
            <p className="flex justify-between gap-4">
              <span>Health cover estimate</span>
              <span>{formatMoney(insuranceNpr ?? 0, 'NPR')}</span>
            </p>
          )}
          {(medicalNpr ?? 0) > 0 && (
            <p className="flex justify-between gap-4">
              <span>Medical estimate</span>
              <span>{formatMoney(medicalNpr ?? 0, 'NPR')}</span>
            </p>
          )}
          <p className="flex justify-between gap-4 border-t pt-3 font-semibold">
            <span>Estimated total</span>
            <span>{totalSafe ? formatMoney(total, 'NPR') : 'Amount exceeds supported range'}</span>
          </p>
        </div>
        <p className="text-xs text-muted-foreground mt-6">
          Draft only. Third-party charges and exchange rates must be confirmed before payment. Visa
          and NOC figures come from country packs; this quote is not an invoice.
        </p>
        {(includeVisa || includeNoc) && (
          <div className="mt-5 grid gap-4 text-xs">
            {includeVisa && <SourcesSection sources={reference.data.visaCharge.sources} />}
            {includeNoc && <SourcesSection sources={reference.data.noc.sources} />}
          </div>
        )}
      </article>
    </Page>
  );
}
