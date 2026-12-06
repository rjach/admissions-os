'use client';

import { useId, useState } from 'react';
import { countWords } from '@/lib/tools/word-count';

/** marketing/05-free-tools.md, tool 11. Questions for the student, never a rewrite. */
const REVIEW_QUESTIONS = [
  'Is it specific to me, or could it describe any applicant?',
  'Is each claim backed by a document in my file?',
  'Does it explain why I chose this course and this institution?',
  'Does it say what I will return to?',
  'Is every sentence in my own words?',
];

/** Counts words against the limit from the Australia pack. Text never leaves the browser. */
export function GsSelfReview({ wordLimit }: { wordLimit: number }) {
  const [answer, setAnswer] = useState('');
  const id = useId();
  const words = countWords(answer);
  const over = words > wordLimit;

  return (
    <div className="tool-layout">
      <form
        className="form"
        aria-label="Answer self-review"
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="field">
          <label className="label" htmlFor={id}>
            Your answer to one question
          </label>
          <textarea
            id={id}
            className="textarea"
            rows={10}
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            aria-describedby={`${id}-hint`}
            spellCheck
          />
          <p id={`${id}-hint`} className="hint">
            Paste or type one answer. It stays in this page and is not sent anywhere.
          </p>
        </div>
      </form>

      <aside className="result" aria-live="polite">
        <p className="eyebrow">Word count</p>
        <p className="result-total">
          {words}
          <span className="small muted"> of {wordLimit}</span>
        </p>
        <div className="meter">
          <progress max={wordLimit} value={Math.min(words, wordLimit)} aria-label="Words used" />
        </div>
        {over ? (
          <p className="field-error">
            {words - wordLimit} words over the limit. Shorten it yourself; keep what is specific to
            you.
          </p>
        ) : null}
        <div className="stack small">
          <p className="subheading">Read it again and ask</p>
          <ul className="ticks">
            {REVIEW_QUESTIONS.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </div>
        <p className="fine">
          This tool does not write, rewrite or score an answer. Your answers must be your own.
        </p>
      </aside>
    </div>
  );
}
