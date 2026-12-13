import { adToBs, bsToAdIso } from '@inicrea/bikram-sambat-core';
import { can } from '@aos/shared';
import { Input, Page, PageHeader, Section, Select } from '@aos/ui';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { PageNoAccess } from '@/components/page-states';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_authed/tools/date-converter')({
  head: () => pageHead('BS and AD dates', 'Tools'),
  component: DateConverterScreen,
});

function convert(input: string, direction: 'ad-to-bs' | 'bs-to-ad'): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return null;
  try {
    if (direction === 'ad-to-bs') {
      const result = adToBs(input);
      return `${result.year}-${String(result.month).padStart(2, '0')}-${String(result.day).padStart(2, '0')}`;
    }
    const parts = input.split('-').map(Number);
    if (parts.length !== 3) return null;
    return bsToAdIso({ year: parts[0] ?? 0, month: parts[1] ?? 0, day: parts[2] ?? 0 });
  } catch {
    return null;
  }
}

function DateConverterScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const crumbs = toolCrumbs('BS and AD dates');
  const [direction, setDirection] = useState<'ad-to-bs' | 'bs-to-ad'>('ad-to-bs');
  const [input, setInput] = useState('');
  if (!can(role, 'tool.read')) return <PageNoAccess crumbs={crumbs} />;
  const result = convert(input, direction);
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="BS and AD dates"
        description="Convert a calendar date for a document. Check the result against the original paper before recording it."
      />
      <Section title="Convert date">
        <div className="grid gap-4 p-5">
          <label className="text-sm">
            Direction
            <Select
              value={direction}
              onChange={(next) => {
                setDirection(next);
                setInput('');
              }}
              options={[
                { value: 'ad-to-bs', label: 'AD to BS' },
                { value: 'bs-to-ad', label: 'BS to AD' },
              ]}
              aria-label="Direction"
            />
          </label>
          <label className="text-sm">
            {direction === 'ad-to-bs' ? 'AD date' : 'BS date'} (YYYY-MM-DD)
            <Input
              className="mt-1"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={direction === 'ad-to-bs' ? '2026-12-11' : '2083-08-25'}
              inputMode="numeric"
            />
          </label>
          {input && (
            <p role="status" className="text-lg font-semibold">
              {result
                ? `${direction === 'ad-to-bs' ? 'BS' : 'AD'}: ${result}`
                : 'Enter a valid date within the supported range.'}
            </p>
          )}
        </div>
      </Section>
      <p className="text-muted-foreground mt-5 text-sm">
        Calendar data: Inicrea Bikram Sambat Core (BS 1975–2100). Conversion is local; the entered
        date is not sent to the server.
      </p>
    </Page>
  );
}
