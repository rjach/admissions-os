'use client';

import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type SubmitEvent, useId, useRef, useState } from 'react';
import { MEETING_KINDS, OFFICE_COUNTS, ROLES } from '@/lib/demo/demo-request';
import { DEMO_STATUS_MESSAGES, type DemoStatus } from '@/lib/demo/messages';
import { Segmented } from './segmented';
import { TextField } from './text-field';

type FieldErrors = Partial<Record<string, string>>;

interface DemoResponse {
  ok: boolean;
  status?: DemoStatus;
  fieldErrors?: FieldErrors;
}

/**
 * The demo request form. It posts to /api/demo; without JavaScript the browser posts the same
 * form and follows a redirect, so the form works either way.
 */
export function DemoForm({ initialStatus }: { initialStatus?: DemoStatus }) {
  const router = useRouter();
  const messageId = useId();
  const statusRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<DemoStatus | undefined>(initialStatus);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      const response = await fetch('/api/demo', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new FormData(event.currentTarget),
      });
      const body = (await response.json()) as DemoResponse;
      if (body.ok) {
        router.push('/demo/sent');
        return;
      }
      setStatus(body.status ?? 'send_failed');
      setFieldErrors(body.fieldErrors ?? {});
    } catch {
      setStatus('send_failed');
      setFieldErrors({});
    } finally {
      setPending(false);
    }
    statusRef.current?.focus();
  }

  return (
    <form
      className="form"
      action="/api/demo"
      method="post"
      noValidate
      onSubmit={(event) => void submit(event)}
      aria-describedby={status ? messageId : undefined}
    >
      <div ref={statusRef} tabIndex={-1} id={messageId} aria-live="assertive">
        {status ? (
          <p className="status status-error" role="alert">
            {DEMO_STATUS_MESSAGES[status]}
          </p>
        ) : null}
      </div>

      <div className="field-row">
        <TextField
          label="Your name"
          name="name"
          autoComplete="name"
          required
          maxLength={120}
          error={fieldErrors.name}
        />
        <TextField
          label="Work email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          maxLength={254}
          error={fieldErrors.email}
        />
      </div>
      <div className="field-row">
        <TextField
          label="Consultancy or company"
          name="organisation"
          autoComplete="organization"
          required
          maxLength={160}
          error={fieldErrors.organisation}
        />
        <TextField
          label="Phone or WhatsApp, optional"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={32}
          error={fieldErrors.phone}
        />
      </div>
      <Segmented legend="Your role" name="role" options={ROLES} required error={fieldErrors.role} />
      <Segmented
        legend="Offices"
        name="offices"
        options={OFFICE_COUNTS}
        required
        error={fieldErrors.offices}
      />
      <Segmented
        legend="Where should we meet?"
        name="meeting"
        options={MEETING_KINDS}
        required
        error={fieldErrors.meeting}
      />
      <MessageField error={fieldErrors.message} />

      {/* Hidden from people and screen readers; bots fill it in. */}
      <div className="honeypot" aria-hidden="true">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <p className="fine">
        We use these details only to arrange the demo. They are sent to our team by email and not
        stored on this website. Please do not include any student’s details.
      </p>
      <div className="actions">
        <button
          type="submit"
          className="btn btn-primary"
          disabled={pending}
          aria-disabled={pending}
        >
          {pending ? <Loader2 aria-hidden="true" className="spin" /> : null}
          {pending ? 'Sending request' : 'Request a demo'}
        </button>
      </div>
    </form>
  );
}

function MessageField({ error }: { error?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        Anything we should know, optional
      </label>
      <textarea
        id={id}
        name="message"
        className="textarea"
        rows={4}
        maxLength={2000}
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
        aria-invalid={error ? true : undefined}
      />
      <p id={`${id}-hint`} className="hint">
        For example, the destinations you send students to, or a good time to visit.
      </p>
      {error ? (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
