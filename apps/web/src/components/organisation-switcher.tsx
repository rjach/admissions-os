import { type Session } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { switchOrganisation } from '@/lib/auth-api';

const SELECT_CLASS =
  'border-input bg-background focus-visible:ring-ring/50 h-11 max-w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-[3px]';

/**
 * Switches the active organisation for a person who belongs to more than one.
 * Every cached answer belonged to the old organisation, so the cache is
 * cleared before anything of the new one loads.
 */
export function OrganisationSwitcher({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const switchMutation = useMutation({
    mutationFn: switchOrganisation,
    onSuccess: async () => {
      queryClient.clear();
      await router.navigate({ to: '/' });
      await router.invalidate();
    },
  });

  return (
    <div className="ml-auto flex flex-col items-end">
      <label htmlFor="organisation-switcher" className="sr-only">
        Organisation
      </label>
      <select
        id="organisation-switcher"
        className={SELECT_CLASS}
        value={session.organisation.id}
        disabled={switchMutation.isPending}
        aria-describedby={switchMutation.isError ? 'organisation-switcher-error' : undefined}
        onChange={(event) => switchMutation.mutate(event.target.value)}
      >
        {session.organisations.map((organisation) => (
          <option key={organisation.id} value={organisation.id}>
            {organisation.name}
          </option>
        ))}
      </select>
      {switchMutation.isError ? (
        <p id="organisation-switcher-error" role="alert" className="text-destructive text-sm">
          Could not switch organisation. Try again.
        </p>
      ) : null}
    </div>
  );
}
