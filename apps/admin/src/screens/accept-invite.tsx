import { FIELD_EXAMPLES, Button, Field, Input } from '@aos/ui';
import { PASSWORD_MIN_LENGTH } from '@aos/shared';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import { FormError, issueFor } from '@/components/form-error';
import { NotFoundState } from '@/components/states';
import { adminAuth } from '@/lib/auth-api';

/**
 * An invited admin sets a name and password, then goes straight to two-factor
 * setup. The token comes from the link's fragment, which never reaches a server log.
 */
export function AcceptInviteScreen({ token }: { token: string | null }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const accept = useMutation({
    mutationFn: adminAuth.acceptInvite,
    onSuccess: async () => {
      await navigate({ to: '/enrol' });
    },
  });

  if (!token) return <NotFoundState />;

  const nameError = checked && !name.trim() ? 'Enter your name' : undefined;
  const passwordError =
    (checked && password.length < PASSWORD_MIN_LENGTH
      ? `Use at least ${String(PASSWORD_MIN_LENGTH)} characters`
      : undefined) ?? issueFor(accept.error, 'body.password');

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (!name.trim() || password.length < PASSWORD_MIN_LENGTH || !token) return;
    accept.mutate({ token, name, password });
  }

  return (
    <AuthCard
      title="Join the admin portal"
      description="Choose your password. Next you will set up two-factor."
      onSubmit={submit}
    >
      <Field label="Your name" error={nameError}>
        <Input
          placeholder={FIELD_EXAMPLES.personName}
          autoComplete="name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </Field>
      <Field
        label="Password"
        hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters.`}
        error={passwordError}
      >
        <Input
          placeholder="A short sentence works well"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
      </Field>
      <FormError error={issueFor(accept.error, 'body.password') ? null : accept.error} />
      <Button type="submit" className="w-full" disabled={accept.isPending}>
        {accept.isPending ? 'Saving' : 'Continue'}
      </Button>
    </AuthCard>
  );
}
