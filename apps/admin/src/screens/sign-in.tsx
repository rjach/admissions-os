import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import { Field } from '@/components/field';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { adminAuth } from '@/lib/auth-api';

/** Step one: email and password. The next step is the code, or setting up an authenticator. */
export function SignInScreen() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState(false);
  const signIn = useMutation({
    mutationFn: adminAuth.signIn,
    onSuccess: async (result) => {
      await navigate({ to: result.next === 'two_factor' ? '/two-factor' : '/enrol' });
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const incomplete = !email.trim() || !password;
    setMissing(incomplete);
    if (!incomplete) signIn.mutate({ email, password });
  }

  return (
    <AuthCard
      title="Sign in to the admin portal"
      description="For Admissions OS staff only. Customer accounts do not work here."
      onSubmit={submit}
    >
      <Field label="Email" error={missing && !email.trim() ? 'Enter your email' : undefined}>
        <Input
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
      </Field>
      <Field label="Password" error={missing && !password ? 'Enter your password' : undefined}>
        <Input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
      </Field>
      <FormError error={signIn.error} />
      <Button type="submit" className="w-full" disabled={signIn.isPending}>
        {signIn.isPending ? 'Signing in' : 'Continue'}
      </Button>
    </AuthCard>
  );
}
