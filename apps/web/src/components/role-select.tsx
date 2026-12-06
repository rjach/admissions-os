import { ASSIGNABLE_ROLES } from '@aos/shared';
import { Field, Select } from '@aos/ui';
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/roles';

export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

const ROLE_OPTIONS = ASSIGNABLE_ROLES.map((role) => ({
  value: role,
  label: ROLE_LABELS[role],
  description: ROLE_DESCRIPTIONS[role],
}));

/** The roles that can be given, each with who it is for. */
export function RoleSelect(props: {
  value: AssignableRole;
  onChange: (role: AssignableRole) => void;
}) {
  return (
    <Field label="Role">
      <Select value={props.value} onChange={props.onChange} options={ROLE_OPTIONS} />
    </Field>
  );
}
