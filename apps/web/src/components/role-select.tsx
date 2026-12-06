import { ASSIGNABLE_ROLES } from '@aos/shared';
import { Label } from '@/components/ui/label';
import { ROLE_LABELS } from '@/lib/roles';

export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

function isAssignableRole(value: string): value is AssignableRole {
  return (ASSIGNABLE_ROLES as readonly string[]).includes(value);
}

/** A native select of the roles that can be given. Native, so phones show their own picker. */
export function RoleSelect(props: {
  id: string;
  value: AssignableRole;
  onChange: (role: AssignableRole) => void;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={props.id}>Role</Label>
      <select
        id={props.id}
        value={props.value}
        onChange={(event) => {
          if (isAssignableRole(event.target.value)) props.onChange(event.target.value);
        }}
        className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-11 w-full rounded-md border px-3 text-base outline-none focus-visible:ring-[3px] md:text-sm"
      >
        {ASSIGNABLE_ROLES.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </select>
    </div>
  );
}
