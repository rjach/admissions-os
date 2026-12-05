import { createFileRoute } from '@tanstack/react-router';
import { NoRecordsState } from '@/components/states';
import { LogoMark } from '@/icons';

export const Route = createFileRoute('/')({
  component: HomePlaceholder,
});

/** Stands in until the first real screen is built. Replace, do not extend. */
function HomePlaceholder() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center">
      <LogoMark aria-hidden="true" className="text-primary size-8" />
      <NoRecordsState
        title="Admissions OS is set up"
        description="No screens have been built yet. They are added one at a time."
      />
    </div>
  );
}
