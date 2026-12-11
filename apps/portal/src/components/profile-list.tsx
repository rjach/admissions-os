import { PROFILE_LIST_LIMITS } from '@aos/shared';
import { Button, DatePicker, Field, Input, Select, Textarea, todayIso } from '@aos/ui';
import type { ChangeEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { PortalSection } from '@/components/portal-page';
import { t, type PlainKey } from '@/i18n/t';
import {
  EMPTY_ROWS,
  type IssueWords,
  type ProfileDraft,
  type ProfileList,
} from '@/lib/profile-draft';

type FieldKind = 'text' | 'year' | 'month' | 'date' | 'outcome' | 'refusalNote';

export interface ListField {
  name: string;
  label: PlainKey;
  kind: FieldKind;
  hint?: PlainKey;
  optional?: boolean;
}

const ISSUE_TEXT: Record<IssueWords, PlainKey> = {
  required: 'form.required',
  year: 'profile.year.invalid',
  month: 'profile.month.invalid',
  order: 'profile.work.order',
};

const OUTCOME_OPTIONS = [
  { value: 'granted', label: t('profile.visaHistory.outcome.granted') },
  { value: 'refused', label: t('profile.visaHistory.outcome.refused') },
  { value: 'withdrawn', label: t('profile.visaHistory.outcome.withdrawn') },
] as const;

type Row = ProfileDraft[ProfileList][number];

/** A row's value for a field, as text. Every draft field but the row key is text. */
function valueOf(row: Row, name: string): string {
  const value = new Map<string, unknown>(Object.entries(row)).get(name);
  return typeof value === 'string' ? value : '';
}

/** What Field passes to its control, so the label, hint and error are tied to it. */
interface ControlLinks {
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

function FieldControl({
  field,
  value,
  onChange,
  ...links
}: ControlLinks & {
  field: ListField;
  value: string;
  onChange: (value: string) => void;
}) {
  const typed = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange(event.target.value);
  switch (field.kind) {
    case 'year':
      return <Input {...links} inputMode="numeric" maxLength={4} value={value} onChange={typed} />;
    case 'month':
      return (
        <Input
          {...links}
          inputMode="numeric"
          maxLength={7}
          placeholder="2024-03"
          value={value}
          onChange={typed}
        />
      );
    case 'date':
      return <DatePicker {...links} value={value} onChange={onChange} max={todayIso()} />;
    case 'outcome':
      return (
        <Select
          {...links}
          value={value === 'granted' || value === 'refused' || value === 'withdrawn' ? value : ''}
          onChange={onChange}
          options={OUTCOME_OPTIONS}
          placeholder={t('profile.choose')}
        />
      );
    case 'refusalNote':
      return <Textarea {...links} value={value} onChange={typed} />;
    case 'text':
      return <Input {...links} value={value} onChange={typed} />;
  }
}

/**
 * One list on the profile (sponsors, education and the rest): its rows of
 * fields, a way to add a row up to the list's limit, and a way to remove one.
 * Changes stay on the page until the student saves the whole profile.
 */
export function ProfileListEditor<List extends ProfileList>({
  list,
  title,
  description,
  fields,
  rows,
  errors,
  onChange,
}: {
  list: List;
  title: PlainKey;
  description: PlainKey;
  fields: readonly ListField[];
  rows: ProfileDraft[List];
  errors: Record<string, IssueWords>;
  onChange: (rows: ProfileDraft[List]) => void;
}) {
  const limit = PROFILE_LIST_LIMITS[list];
  const full = rows.length >= limit;

  // The casts below keep each list's row type: a row only ever has one text field replaced,
  // and rows are only removed or added from EMPTY_ROWS for the same list.
  function update(index: number, name: string, value: string) {
    onChange(
      rows.map((row, at) => (at === index ? { ...row, [name]: value } : row)) as ProfileDraft[List],
    );
  }

  return (
    <PortalSection title={t(title)} description={t(description)}>
      <div className="divide-y">
        {rows.length === 0 ? (
          <p className="text-muted-foreground px-4 py-3 text-[13px]">{t('profile.list.empty')}</p>
        ) : null}
        {rows.map((row, index) => (
          <fieldset key={row.rowKey} className="grid gap-3 px-4 py-4">
            <legend className="sr-only">{t('profile.list.entry', { number: index + 1 })}</legend>
            <div className="flex items-center justify-between gap-2">
              <p aria-hidden="true" className="text-[13px] font-medium">
                {t('profile.list.entry', { number: index + 1 })}
              </p>
              <Button
                variant="destructive-ghost"
                size="sm"
                aria-label={t('profile.list.removeLabel', { number: index + 1 })}
                onClick={() => onChange(rows.filter((_, at) => at !== index) as ProfileDraft[List])}
              >
                <Trash2 aria-hidden="true" />
                {t('profile.list.remove')}
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {fields
                .filter(
                  (field) => field.kind !== 'refusalNote' || valueOf(row, 'outcome') === 'refused',
                )
                .map((field) => {
                  const issue = errors[`${list}.${String(index)}.${field.name}`];
                  return (
                    <Field
                      key={field.name}
                      label={t(field.label)}
                      aside={field.optional ? t('form.optional') : undefined}
                      hint={field.hint ? t(field.hint) : undefined}
                      error={issue ? t(ISSUE_TEXT[issue]) : undefined}
                      className={field.kind === 'refusalNote' ? 'sm:col-span-2' : undefined}
                    >
                      <FieldControl
                        field={field}
                        value={valueOf(row, field.name)}
                        onChange={(value) => update(index, field.name, value)}
                      />
                    </Field>
                  );
                })}
            </div>
          </fieldset>
        ))}
        <div className="flex items-center gap-3 px-4 py-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={full}
            onClick={() => onChange([...rows, EMPTY_ROWS[list]()] as ProfileDraft[List])}
          >
            <Plus aria-hidden="true" />
            {t('profile.list.add')}
          </Button>
          {full ? (
            <span className="text-muted-foreground text-[13px]">{t('profile.list.full')}</span>
          ) : null}
        </div>
      </div>
    </PortalSection>
  );
}
