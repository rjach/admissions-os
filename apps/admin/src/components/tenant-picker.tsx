import { Avatar, Combobox, useDebouncedValue, type ComboboxOption } from '@aos/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { tenantQuery, tenantsQuery } from '@/lib/admin-api';

/** The name of a tenant chosen by ID, for a picker that shows a choice made earlier. */
export function useTenantName(organisationId: string | null): string | undefined {
  const tenant = useQuery({
    ...tenantQuery(organisationId ?? ''),
    enabled: organisationId !== null,
  });
  return tenant.data?.organisation.name;
}

/** Pick a tenant by name. Searches the server as the person types. */
export function TenantPicker({
  value,
  onChange,
  id,
  clearable = false,
  placeholder = 'Choose a tenant',
  ...aria
}: {
  value: string | null;
  onChange: (organisationId: string | null) => void;
  id?: string;
  clearable?: boolean;
  placeholder?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const [search, setSearch] = useState('');
  const settled = useDebouncedValue(search.trim());
  const tenants = useInfiniteQuery(tenantsQuery(settled));
  const chosenName = useTenantName(value);
  const options: ComboboxOption[] = (tenants.data?.pages[0]?.items ?? []).map((tenant) => ({
    value: tenant.id,
    label: tenant.name,
    description: `${tenant.countryCode} · ${tenant.planCode ?? 'No plan'}`,
    icon: <Avatar name={tenant.name} size="sm" shape="square" />,
  }));
  return (
    <Combobox
      {...(id ? { id } : {})}
      {...aria}
      value={value}
      onChange={onChange}
      options={options}
      onSearchChange={setSearch}
      loading={tenants.isFetching}
      selectedLabel={chosenName ?? 'Loading tenant'}
      placeholder={placeholder}
      clearable={clearable}
      searchPlaceholder="Search tenants by name"
      emptyText="No tenant has that name"
    />
  );
}
