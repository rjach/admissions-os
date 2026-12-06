'use client';

import { useState } from 'react';
import { formatMoney } from '@/lib/format';
import { parseCount, parseDecimalTenThousandths, parseWholeAmount } from '@/lib/tools/amounts';
import {
  commissionAtStake,
  LEAK_AREAS,
  untrackedAreas,
  type LeakAreaId,
} from '@/lib/tools/commission';
import { Segmented } from '../segmented';
import { TextField } from '../text-field';

const MAX_STUDENTS = 100_000;
const MAX_RATE_PERCENT_TEN_THOUSANDTHS = 1_000_000;

/** Commission at stake from the owner's own numbers. Nothing is sent or stored. */
export function CommissionEstimator() {
  const [students, setStudents] = useState('');
  const [tuition, setTuition] = useState('');
  const [rate, setRate] = useState('');
  const [tracked, setTracked] = useState<Record<LeakAreaId, 'yes' | 'no' | undefined>>({
    deferrals: undefined,
    withdrawals: undefined,
    continuing: undefined,
    scholarships: undefined,
    short_payments: undefined,
  });

  const studentCount = parseCount(students, MAX_STUDENTS);
  const tuitionMinor = parseWholeAmount(tuition);
  const ratePercent = parseDecimalTenThousandths(rate);
  const rateValid = ratePercent !== undefined && ratePercent <= MAX_RATE_PERCENT_TEN_THOUSANDTHS;

  const atStake =
    studentCount !== undefined && tuitionMinor !== undefined && rateValid
      ? commissionAtStake({
          studentsEnrolled: studentCount,
          averageTuitionMinor: tuitionMinor,
          ratePercentTenThousandths: ratePercent,
        })
      : undefined;

  const answeredYes = new Set(
    LEAK_AREAS.filter((area) => tracked[area.id] === 'yes').map((area) => area.id),
  );
  const anyAnswered = LEAK_AREAS.some((area) => tracked[area.id] !== undefined);
  const toCheck = untrackedAreas(answeredYes).filter((area) => tracked[area.id] === 'no');

  return (
    <div className="tool-layout">
      <form
        className="form"
        aria-label="Commission at stake"
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="field-row">
          <TextField
            tabular
            inputMode="decimal"
            label="Students enrolled in Australia last year"
            hint="A whole number."
            value={students}
            onChange={setStudents}
            error={
              students !== '' && studentCount === undefined ? 'Enter a whole number.' : undefined
            }
          />
          <TextField
            tabular
            inputMode="decimal"
            label="Average first-year tuition (AUD)"
            hint="Whole dollars."
            value={tuition}
            onChange={setTuition}
            error={
              tuition !== '' && tuitionMinor === undefined
                ? 'Enter a whole amount in dollars.'
                : undefined
            }
          />
        </div>
        <TextField
          tabular
          inputMode="decimal"
          label="Average commission rate (%)"
          hint="From your agreements. For example 15 or 12.5."
          value={rate}
          onChange={setRate}
          error={rate !== '' && !rateValid ? 'Enter a percentage from 0 to 100.' : undefined}
        />
        <div className="stack">
          <p className="label">Which of these does your office track today?</p>
          {LEAK_AREAS.map((area) => (
            <div key={area.id} className="question">
              <Segmented
                legend={area.label}
                name={area.id}
                options={[
                  { value: 'yes', label: 'We track it' },
                  { value: 'no', label: 'We do not' },
                ]}
                value={tracked[area.id]}
                onChange={(value) => {
                  setTracked((current) => ({ ...current, [area.id]: value }));
                }}
              />
            </div>
          ))}
        </div>
      </form>

      <aside className="result" aria-live="polite">
        <p className="eyebrow">Commission at stake each year</p>
        {atStake !== undefined ? (
          <p className="result-total">{formatMoney(atStake, 'AUD')}</p>
        ) : (
          <p className="small muted">Enter students, tuition and rate to see the amount.</p>
        )}
        <p className="fine">
          This is the commission your own numbers put at stake in a year. It is not an estimate of
          what is missing: we have no data on that yet, so we do not guess.
        </p>
        {anyAnswered ? (
          toCheck.length === 0 ? (
            <p className="small">Nothing to add from your answers so far.</p>
          ) : (
            <div className="stack small">
              <p className="subheading">Where to look first</p>
              <ul className="ticks">
                {toCheck.map((area) => (
                  <li key={area.id}>
                    <strong>{area.label}.</strong> {area.whereToLook}
                  </li>
                ))}
              </ul>
            </div>
          )
        ) : null}
        <p className="fine">What you enter stays on this page.</p>
      </aside>
    </div>
  );
}
