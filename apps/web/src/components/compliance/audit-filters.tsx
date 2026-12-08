import { type AuditFilter } from '@aos/shared';
import { Button, Combobox, DatePicker, Field, Select, todayIso } from '@aos/ui';
import { X } from 'lucide-react';
import { MemberPicker } from '@/components/pickers';
import { FilterBar } from '@/components/record-list';
import { AUDIT_ACTION_LABELS, AUDIT_RECORD_TYPE_LABELS } from '@/lib/compliance-labels';

const ALL = 'all';
/** An action code: `area.verb`, lower case. */
const ACTION_CODE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_.]*$/;

/** Turns typed text into an action code, such as "Student.Create " into "student.create". */
export function normaliseActionCode(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, '_');
}

/** @returns true when any filter is set */
export function hasAuditFilter(filter: AuditFilter): boolean {
  return Object.keys(filter).length > 0;
}

/**
 * Filters of the audit viewer. Each applies as it is chosen. A person is
 * picked by name; an action is picked from the common ones, or typed as a
 * code; the record type is picked from a list.
 */
export function AuditFilters({
  filter,
  onChange,
}: {
  filter: AuditFilter;
  onChange: (next: Partial<AuditFilter>) => void;
}) {
  const actionOptions = Object.entries(AUDIT_ACTION_LABELS).map(([code, label]) => ({
    value: code,
    label,
    description: code,
    keywords: [code],
  }));
  const typeOptions = [
    { value: ALL, label: 'All record types' },
    ...Object.entries(AUDIT_RECORD_TYPE_LABELS).map(([value, label]) => ({ value, label })),
  ];
  return (
    <div className="grid gap-2">
      <FilterBar>
        <Field label="From">
          <DatePicker
            placeholder="Any day"
            value={filter.from ?? ''}
            onChange={(from) => onChange({ from })}
            max={filter.to ?? todayIso()}
          />
        </Field>
        <Field label="To">
          <DatePicker
            placeholder="Any day"
            value={filter.to ?? ''}
            onChange={(to) => onChange({ to })}
            max={todayIso()}
            {...(filter.from ? { min: filter.from } : {})}
          />
        </Field>
        <Field label="Person">
          <MemberPicker
            value={filter.memberId ?? null}
            onChange={(memberId) => onChange({ memberId: memberId ?? undefined })}
            placeholder="Anyone"
            clearable
          />
        </Field>
        <Field label="Action">
          <Combobox
            value={filter.action ?? null}
            onChange={(action) =>
              onChange({ action: action && ACTION_CODE.test(action) ? action : undefined })
            }
            options={actionOptions}
            placeholder="Any action"
            searchPlaceholder="Search, or type a code"
            emptyText="No action matches"
            allowCustom
            normaliseCustom={normaliseActionCode}
            clearable
            {...(filter.action
              ? { selectedLabel: AUDIT_ACTION_LABELS[filter.action] ?? filter.action }
              : {})}
          />
        </Field>
        <Field label="Record type">
          <Select
            value={filter.resourceType ?? ALL}
            onChange={(resourceType) =>
              onChange({ resourceType: resourceType === ALL ? undefined : resourceType })
            }
            options={typeOptions}
          />
        </Field>
      </FilterBar>
      {hasAuditFilter(filter) ? (
        <div>
          <Button
            variant="quiet"
            size="sm"
            onClick={() =>
              onChange({
                from: undefined,
                to: undefined,
                memberId: undefined,
                action: undefined,
                resourceType: undefined,
              })
            }
          >
            <X aria-hidden="true" />
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
