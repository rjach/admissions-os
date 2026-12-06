'use client';

import { Printer } from 'lucide-react';
import { useState } from 'react';
import {
  SELF_CHECK_QUESTIONS,
  selfCheckResult,
  type SelfCheckAnswer,
} from '@/lib/tools/self-check';
import { Segmented } from '../segmented';

const ANSWERS = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unsure', label: 'Not sure' },
] as const;

export interface RuleSummary {
  code: string;
  text: string;
  confidenceLabel: string;
}

function groupsInOrder(): string[] {
  return [...new Set(SELF_CHECK_QUESTIONS.map((question) => question.group))];
}

/** The 2083 self-check. Answers stay in this page; nothing is sent or stored. */
export function SelfCheckTool({ rules }: { rules: Record<string, RuleSummary> }) {
  const [answers, setAnswers] = useState<Record<string, SelfCheckAnswer | undefined>>({});
  const result = selfCheckResult(answers);
  const complete = result.answered === result.total;

  return (
    <div className="tool-layout">
      <form
        className="stack"
        aria-label="Self-check questions"
        onSubmit={(event) => event.preventDefault()}
      >
        {groupsInOrder().map((group) => (
          <section key={group} className="question-group" aria-labelledby={`group-${group}`}>
            <h2 id={`group-${group}`} className="eyebrow">
              {group}
            </h2>
            {SELF_CHECK_QUESTIONS.filter((question) => question.group === group).map((question) => (
              <div key={question.id} className="question">
                <Segmented
                  legend={question.text}
                  name={question.id}
                  options={ANSWERS}
                  value={answers[question.id]}
                  onChange={(answer) => {
                    setAnswers((current) => ({ ...current, [question.id]: answer }));
                  }}
                />
              </div>
            ))}
          </section>
        ))}
      </form>

      <aside className="result" aria-live="polite">
        <p className="eyebrow">Your gaps</p>
        <p className="small muted tabular">
          {result.answered} of {result.total} answered
        </p>
        <div className="meter">
          <progress max={result.total} value={result.answered} aria-label="Questions answered" />
        </div>
        {result.answered === 0 ? (
          <p className="small muted">
            Answer the questions. Each “No” or “Not sure” adds the rule it relates to here.
          </p>
        ) : result.gaps.length === 0 ? (
          <p className="small">
            {complete
              ? 'No gaps from your answers. Keep the evidence for each one where you can find it in an hour.'
              : 'No gaps so far.'}
          </p>
        ) : (
          <ol className="stack small gaps">
            {result.gaps.map((gap) => {
              const rule = rules[gap.ruleCode];
              return (
                <li key={gap.ruleCode} className="stack">
                  <p>
                    <strong>What the rule asks:</strong> {rule?.text}
                  </p>
                  <p className="fine">{rule?.confidenceLabel}</p>
                  <ul className="ticks no">
                    {gap.questions.map(({ question, answer }) => (
                      <li key={question.id}>
                        {answer === 'no' ? 'No' : 'Not sure'}: {question.text}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
        )}
        <div className="actions no-print">
          <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
            <Printer aria-hidden="true" />
            Print
          </button>
        </div>
        <p className="fine">Your answers stay on this page. Nothing is sent or saved.</p>
      </aside>
    </div>
  );
}
