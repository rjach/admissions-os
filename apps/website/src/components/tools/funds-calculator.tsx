'use client';

import { useState } from 'react';
import { formatMoney } from '@/lib/format';
import { parseCount, parseDecimalTenThousandths, parseWholeAmount } from '@/lib/tools/amounts';
import {
  convertAudToNpr,
  fundsWorksheet,
  type FundsLineKind,
  type LivingCostFigures,
} from '@/lib/tools/funds';
import { Segmented } from '../segmented';
import { TextField } from '../text-field';

const MAX_CHILDREN = 10;

const LINE_LABEL: Record<FundsLineKind, string> = {
  course: 'Course fee, first year',
  living_student: 'Living costs, student',
  living_partner: 'Living costs, partner',
  living_child: 'Living costs, children',
  travel: 'Travel',
};

/** Adds the person's amounts to the pack's living costs. Nothing is sent or stored. */
export function FundsCalculator({ livingCosts }: { livingCosts: LivingCostFigures }) {
  const [courseFee, setCourseFee] = useState('');
  const [travel, setTravel] = useState('');
  const [family, setFamily] = useState<'no' | 'yes'>('no');
  const [partner, setPartner] = useState<'no' | 'yes'>('no');
  const [children, setChildren] = useState('0');
  const [rate, setRate] = useState('');

  const courseFeeMinor = parseWholeAmount(courseFee);
  const travelMinor = travel.trim() === '' ? 0 : parseWholeAmount(travel);
  const childCount = family === 'yes' ? parseCount(children, MAX_CHILDREN) : 0;
  const rateTenThousandths = rate.trim() === '' ? undefined : parseDecimalTenThousandths(rate);

  const ready =
    courseFeeMinor !== undefined && travelMinor !== undefined && childCount !== undefined;
  const worksheet = ready
    ? fundsWorksheet(
        {
          courseFeeMinor,
          travelMinor,
          includePartner: family === 'yes' && partner === 'yes',
          children: childCount,
        },
        livingCosts,
      )
    : undefined;

  return (
    <div className="tool-layout">
      <form
        className="form"
        aria-label="Funds calculator"
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="field-row">
          <TextField
            tabular
            inputMode="numeric"
            label="Course fee for the first year (AUD)"
            hint="From the offer letter. Whole dollars."
            value={courseFee}
            onChange={setCourseFee}
            error={
              courseFee !== '' && courseFeeMinor === undefined
                ? 'Enter a whole amount in dollars, such as 32000.'
                : undefined
            }
          />
          <TextField
            tabular
            inputMode="numeric"
            label="Travel (AUD)"
            hint="Your own estimate of travel costs. Leave blank for none."
            value={travel}
            onChange={setTravel}
            error={travelMinor === undefined ? 'Enter a whole amount in dollars.' : undefined}
          />
        </div>
        <Segmented
          legend="Family members coming with the student"
          name="family"
          options={[
            { value: 'no', label: 'No' },
            { value: 'yes', label: 'Yes, under an exception' },
          ]}
          value={family}
          onChange={setFamily}
          hint="Most students can no longer include family. See the rule below before choosing Yes."
        />
        {family === 'yes' ? (
          <div className="field-row">
            <Segmented
              legend="Partner"
              name="partner"
              options={[
                { value: 'no', label: 'No partner' },
                { value: 'yes', label: 'Partner included' },
              ]}
              value={partner}
              onChange={setPartner}
            />
            <TextField
              tabular
              inputMode="numeric"
              label="Children included"
              hint={`0 to ${String(MAX_CHILDREN)}.`}
              value={children}
              onChange={setChildren}
              error={
                childCount === undefined
                  ? `Enter a number from 0 to ${String(MAX_CHILDREN)}.`
                  : undefined
              }
            />
          </div>
        ) : null}
        <TextField
          tabular
          label="Exchange rate (NPR for 1 AUD), optional"
          hint="Use your bank’s rate today. We do not supply one."
          value={rate}
          onChange={setRate}
          inputMode="decimal"
          error={
            rate !== '' && rateTenThousandths === undefined
              ? 'Enter a rate such as 91.25.'
              : undefined
          }
        />
      </form>

      <aside className="result" aria-live="polite">
        <p className="eyebrow">Worksheet total</p>
        {worksheet ? (
          <>
            <p className="result-total">{formatMoney(worksheet.totalMinor, worksheet.currency)}</p>
            {rateTenThousandths !== undefined ? (
              <p className="small tabular">
                About{' '}
                {formatMoney(convertAudToNpr(worksheet.totalMinor, rateTenThousandths), 'NPR')} at{' '}
                {rate} NPR per AUD
              </p>
            ) : null}
            <ul className="lines tabular">
              {worksheet.lines.map((line) => (
                <li key={line.kind}>
                  <span>
                    {LINE_LABEL[line.kind]}
                    {line.quantity > 1 ? ` × ${String(line.quantity)}` : ''}
                  </span>
                  <span>{formatMoney(line.amountMinor, worksheet.currency)}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="small muted">Enter the course fee to see the total.</p>
        )}
        <p className="fine">
          This is a calculation aid, not the official requirement, and says nothing about whether a
          visa will be granted. The official requirement may include other amounts. Check the
          Department of Home Affairs site.
        </p>
        <p className="fine">What you enter stays on this page.</p>
      </aside>
    </div>
  );
}
