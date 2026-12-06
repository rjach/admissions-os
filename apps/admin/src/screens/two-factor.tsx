import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { AuthCard, CODE_PATTERN } from '@/components/auth-card';
import { Field } from '@/components/field';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { adminAuth } from '@/lib/auth-api';

/** Step two: the six-digit code from the authenticator app. */
export function TwoFactorScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(false);
  const verify = useMutation({
    mutationFn: adminAuth.verifyCode,
    onSuccess: async () => {
      queryClient.clear();
      await navigate({ to: '/tenants' });
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const wrongShape = !CODE_PATTERN.test(code);
    setInvalid(wrongShape);
    if (!wrongShape) verify.mutate(code);
  }

  return (
    <AuthCard
      title="Enter your code"
      description="Open your authenticator app and enter the six-digit code for Admissions OS."
      onSubmit={submit}
    >
      <Field label="Code" error={invalid ? 'Enter the six digits' : undefined}>
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => {
            setCode(event.target.value.trim());
          }}
        />
      </Field>
      <FormError error={verify.error} />
      <Button type="submit" className="w-full" disabled={verify.isPending}>
        {verify.isPending ? 'Checking' : 'Sign in'}
      </Button>
      <Link
        to="/sign-in"
        className="text-primary block text-center text-sm underline underline-offset-4"
      >
        Start again
      </Link>
    </AuthCard>
  );
}
