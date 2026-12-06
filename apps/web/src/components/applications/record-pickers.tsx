import { SearchTextSchema } from '@aos/shared';
import { Combobox, useDebouncedValue, type ComboboxOption } from '@aos/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { STUDENT_STAGE_LABELS } from '@/lib/labels';
import { providerPickerQueryOptions } from '@/lib/providers-api';
import { studentListQueryOptions, studentSearchQueryOptions } from '@/lib/students-api';

/** The props a `Field` passes to its control, so the label, hint and error reach it. */
interface FieldControlProps {
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-label'?: string;
}

const NO_FILTERS = {};

/**
 * Pick a student by name. Before anything is typed it offers the first page
 * of the person's students; typing searches on the server. The search text
 * travels in a request body, never the address (personal-data.md).
 */
export function StudentPicker({
  value,
  onChange,
  selectedLabel,
  ...field
}: FieldControlProps & {
  value: string | null;
  onChange: (studentId: string | null, name: string | null) => void;
  selectedLabel?: string;
}) {
  const [text, setText] = useState('');
  const settled = useDebouncedValue(text.trim());
  const searching = SearchTextSchema.safeParse(settled).success;
  const listed = useInfiniteQuery({
    ...studentListQueryOptions(NO_FILTERS),
    enabled: !searching,
  });
  const found = useInfiniteQuery({
    ...studentSearchQueryOptions(NO_FILTERS, settled),
    enabled: searching,
  });
  const source = searching ? found : listed;
  const students = source.data?.pages.flatMap((page) => page.items) ?? [];
  const options: ComboboxOption[] = students.map((student) => ({
    value: student.id,
    label: student.fullName,
    description: STUDENT_STAGE_LABELS[student.stage],
  }));
  return (
    <Combobox
      value={value}
      onChange={(studentId) =>
        onChange(studentId, students.find((student) => student.id === studentId)?.fullName ?? null)
      }
      options={options}
      onSearchChange={setText}
      placeholder="Choose a student"
      searchPlaceholder="Search by name, phone or email"
      emptyText={source.isError ? 'Could not load students' : 'No student matches'}
      loading={source.isFetching && students.length === 0}
      {...(selectedLabel ? { selectedLabel } : {})}
      {...field}
    />
  );
}

/**
 * Pick an active provider by name. Each option says whether the provider
 * can take applications today, so nobody picks a closed one by surprise.
 */
export function ProviderPicker({
  value,
  onChange,
  placeholder = 'Choose a provider',
  clearable = false,
  ...field
}: FieldControlProps & {
  value: string | null;
  onChange: (providerId: string | null) => void;
  placeholder?: string;
  clearable?: boolean;
}) {
  const providers = useQuery(providerPickerQueryOptions);
  const options: ComboboxOption[] = (providers.data?.items ?? []).map((provider) => ({
    value: provider.id,
    label: provider.name,
    description:
      provider.gates.length === 0 ? 'Open for applications' : 'Not open for applications yet',
    ...(provider.registration?.registrationCode
      ? { keywords: [provider.registration.registrationCode] }
      : {}),
  }));
  return (
    <Combobox
      value={value}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Search by name or code"
      emptyText={providers.isError ? 'Could not load providers' : 'No provider matches'}
      loading={providers.isPending}
      clearable={clearable}
      {...field}
    />
  );
}
