import { type Role } from '@aos/shared';
import { Avatar, Combobox, Select, type ComboboxOption } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { directoryQueryOptions } from '@/lib/members-api';
import { formatIntake, upcomingMonths } from '@/lib/format';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { ROLE_LABELS } from '@/lib/roles';

/** How many months ahead an intake can be picked. Two years covers every planning conversation. */
const INTAKE_MONTHS_AHEAD = 24;

/** The props a `Field` passes to its control, so the label, hint and error reach it. */
interface FieldControlProps {
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-label'?: string;
}

/**
 * Pick a colleague by name. Lists active members from the directory, with
 * their role, so nobody has to know or type an ID.
 */
export function MemberPicker({
  value,
  onChange,
  roles,
  excludeId,
  placeholder = 'Choose a person',
  clearable = false,
  selectedLabel,
  noteMissingQualification = false,
  ...field
}: FieldControlProps & {
  value: string | null;
  onChange: (memberId: string | null) => void;
  /** Only people with these roles, such as those who can counsel. */
  roles?: readonly Role[];
  /** Leave one person out, such as the member whose work is being moved. */
  excludeId?: string;
  placeholder?: string;
  clearable?: boolean;
  /** The name to show for the current value before the directory has loaded. */
  selectedLabel?: string;
  /**
   * Says "No qualification record" beside a person the staff register has no
   * degree or training for, when choosing a counsellor. Nothing is blocked.
   */
  noteMissingQualification?: boolean;
}) {
  const directory = useQuery(directoryQueryOptions);
  const options: ComboboxOption[] = (directory.data?.items ?? [])
    .filter((member) => !roles || roles.includes(member.role))
    .filter((member) => member.id !== excludeId)
    .map((member) => ({
      value: member.id,
      label: member.name,
      description:
        noteMissingQualification && member.hasQualificationRecord === false
          ? `${ROLE_LABELS[member.role]} · No qualification record`
          : ROLE_LABELS[member.role],
      icon: <Avatar name={member.name} size="sm" />,
    }));
  return (
    <Combobox
      value={value}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Search by name"
      emptyText={directory.isError ? 'Could not load your colleagues' : 'No one matches'}
      loading={directory.isPending}
      clearable={clearable}
      {...(selectedLabel ? { selectedLabel } : {})}
      {...field}
    />
  );
}

const ALL = 'all';

/** Open branches, by name. */
function useOpenBranches() {
  const branches = useQuery(branchPickerQueryOptions);
  return (branches.data?.items ?? []).filter((branch) => branch.status === 'open');
}

/** @returns a function that names a branch by its ID, for showing beside a record */
export function useBranchNames(): (branchId: string) => string {
  const branches = useQuery(branchPickerQueryOptions);
  return (branchId) =>
    branches.data?.items.find((branch) => branch.id === branchId)?.name ?? 'Branch';
}

/** Pick one open branch. */
export function BranchSelect({
  value,
  onChange,
  ...field
}: FieldControlProps & { value: string; onChange: (branchId: string) => void }) {
  const options = useOpenBranches().map((branch) => ({ value: branch.id, label: branch.name }));
  return (
    <Select
      value={value}
      onChange={onChange}
      options={options}
      placeholder="Choose a branch"
      {...field}
    />
  );
}

/** A filter on branch: every branch, or one. */
export function BranchFilter({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (branchId: string | undefined) => void;
}) {
  const options = [
    { value: ALL, label: 'All branches' },
    ...useOpenBranches().map((branch) => ({ value: branch.id, label: branch.name })),
  ];
  return (
    <Select
      aria-label="Branch"
      value={value ?? ALL}
      onChange={(next) => onChange(next === ALL ? undefined : next)}
      options={options}
    />
  );
}

/**
 * A filter on a fixed list of codes, such as a stage, with an "all" choice.
 *
 * @param allLabel - What "no filter" is called, such as "All stages"
 */
export function CodeFilter<Code extends string>({
  label,
  allLabel,
  value,
  onChange,
  options,
}: {
  label: string;
  allLabel: string;
  value: Code | undefined;
  onChange: (code: Code | undefined) => void;
  options: readonly { value: Code; label: string }[];
}) {
  return (
    <Select<Code | typeof ALL>
      aria-label={label}
      value={value ?? ALL}
      onChange={(next) => onChange(next === ALL ? undefined : next)}
      options={[{ value: ALL, label: allLabel }, ...options]}
    />
  );
}

/** Pick the month a student aims to start, as `YYYY-MM`. */
export function IntakePicker({
  value,
  onChange,
  placeholder = 'Choose a month',
  ...field
}: FieldControlProps & {
  value: string | null;
  onChange: (intake: string | null) => void;
  placeholder?: string;
}) {
  const options = upcomingMonths(INTAKE_MONTHS_AHEAD, new Date());
  return (
    <Combobox
      value={value}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Search months"
      emptyText="No month matches"
      clearable
      {...(value ? { selectedLabel: formatIntake(value) } : {})}
      {...field}
    />
  );
}
