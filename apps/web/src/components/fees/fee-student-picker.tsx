import { SearchTextSchema } from '@aos/shared';
import { Combobox, useDebouncedValue, type ComboboxOption } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { feeStudentSearchQueryOptions } from '@/lib/fees-api';

interface FieldControlProps {
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}

/**
 * Pick a student by name, from those in the person's fee scope. Finance sees
 * names only, never the student record. Typing searches on the server; the
 * text travels in a request body, never the address.
 */
export function FeeStudentPicker({
  value,
  selectedLabel,
  onChange,
  ...field
}: FieldControlProps & {
  value: string | null;
  selectedLabel: string | null;
  onChange: (student: { id: string; fullName: string } | null) => void;
}) {
  const [text, setText] = useState('');
  const settled = useDebouncedValue(text.trim());
  const searching = SearchTextSchema.safeParse(settled).success;
  const found = useQuery({ ...feeStudentSearchQueryOptions(settled), enabled: searching });
  const students = searching ? (found.data?.items ?? []) : [];
  const options: ComboboxOption[] = students.map((student) => ({
    value: student.id,
    label: student.fullName,
  }));
  return (
    <Combobox
      value={value}
      onChange={(studentId) =>
        onChange(students.find((student) => student.id === studentId) ?? null)
      }
      options={options}
      onSearchChange={setText}
      placeholder="Choose a student"
      searchPlaceholder="Search by name"
      emptyText={
        !searching
          ? 'Type at least two letters of the name'
          : found.isError
            ? 'Could not search. Try again.'
            : 'No student matches'
      }
      loading={searching && found.isFetching}
      {...(selectedLabel ? { selectedLabel } : {})}
      {...field}
    />
  );
}
