import { CheckboxGroup } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { branchPickerQueryOptions } from '@/lib/organisation-api';

/**
 * Pick the open branches a member works in. Their branches decide which
 * leads and students they see; an owner sees every branch either way.
 */
export function BranchCheckboxes({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (branchIds: string[]) => void;
  error?: string | undefined;
}) {
  const branches = useQuery(branchPickerQueryOptions);
  const options = (branches.data?.items ?? [])
    .filter((branch) => branch.status === 'open')
    .map((branch) => ({
      value: branch.id,
      label: branch.name,
      ...(branch.address ? { description: branch.address } : {}),
    }));
  if (branches.isError) {
    return (
      <p className="text-destructive text-[13px]">
        Could not load the branches. Close this and try again.
      </p>
    );
  }
  if (!branches.isPending && options.length === 0) {
    return (
      <p className="text-muted-foreground text-[13px]">
        No branches yet. Add one under Settings, Branches, then choose it here.
      </p>
    );
  }
  return (
    <CheckboxGroup
      legend="Branches"
      options={options}
      value={value}
      onChange={onChange}
      error={error}
    />
  );
}
