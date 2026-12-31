import { FIELD_EXAMPLES, Button, Field, Input, QrCode } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { AuthCard, CODE_PATTERN } from '@/components/auth-card';
import { FormError } from '@/components/form-error';
import { adminAuth } from '@/lib/auth-api';

const GROUP_SIZE = 4;

/** Splits the setup key into groups of four so it can be typed without losing the place. */
export function groupKey(secret: string): string {
  return secret.match(new RegExp(`.{1,${String(GROUP_SIZE)}}`, 'g'))?.join(' ') ?? secret;
}

/**
 * Two-factor is mandatory for admins. The setup key is shown once, after the
 * person asks for it, and is kept only in this page's memory.
 */
export function EnrolScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(false);
  const start = useMutation({ mutationFn: adminAuth.startEnrolment });
  const confirm = useMutation({
    mutationFn: adminAuth.confirmEnrolment,
    onSuccess: async () => {
      queryClient.clear();
      await navigate({ to: '/tenants' });
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!start.data) {
      start.mutate();
      return;
    }
    const wrongShape = !CODE_PATTERN.test(code);
    setInvalid(wrongShape);
    if (!wrongShape) confirm.mutate(code);
  }

  return (
    <AuthCard
      title="Set up two-factor"
      description="Every admin signs in with a code from an authenticator app. Set it up once to continue."
      onSubmit={submit}
    >
      {start.data ? (
        <>
          <div className="bg-muted space-y-2 rounded-md p-3">
            <p className="text-sm">
              In your authenticator app, choose to scan a QR code and point your phone at this one.
              It is shown only now.
            </p>
            <QrCode
              value={start.data.otpauthUri}
              label="QR code that adds Admissions OS to your authenticator app"
              className="mx-auto"
            />
            <p className="text-sm">
              If you cannot scan, type this key into your app, or open the link on this device.
            </p>
            <code className="bg-background block rounded border p-2 font-mono text-sm break-all">
              {groupKey(start.data.secret)}
            </code>
            <a
              href={start.data.otpauthUri}
              className="text-primary-ink text-sm underline underline-offset-4"
            >
              Open in authenticator app
            </a>
          </div>
          <Field label="Code from the app" error={invalid ? 'Enter the six digits' : undefined}>
            <Input
              placeholder={FIELD_EXAMPLES.oneTimeCode}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) => {
                setCode(event.target.value.trim());
              }}
            />
          </Field>
          <FormError error={confirm.error} />
          <Button type="submit" className="w-full" pending={confirm.isPending}>
            {confirm.isPending ? 'Checking' : 'Turn on two-factor'}
          </Button>
        </>
      ) : (
        <>
          <FormError error={start.error} />
          <Button type="submit" className="w-full" disabled={start.isPending}>
            {start.isPending ? 'Preparing' : 'Show my setup key'}
          </Button>
        </>
      )}
    </AuthCard>
  );
}
