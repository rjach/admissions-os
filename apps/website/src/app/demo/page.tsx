import { DemoForm } from '@/components/demo-form';
import { Eyebrow, PageHead, Ticks } from '@/components/ui';
import { isDemoStatus } from '@/lib/demo/messages';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/demo');

interface Props {
  searchParams: Promise<{ status?: string | string[] }>;
}

export default async function DemoPage({ searchParams }: Props) {
  const { status } = await searchParams;
  const initialStatus = typeof status === 'string' && isDemoStatus(status) ? status : undefined;

  return (
    <>
      <PageHead
        eyebrow="Book a demo"
        title="Bring one student file. See what it finds."
        lede="A 30-minute demo at your office in Kathmandu, or online. Bring your documentation officer."
      />
      <section className="section">
        <div className="wrap two-col">
          <DemoForm initialStatus={initialStatus} />
          <aside className="stack">
            <div className="aside-box">
              <Eyebrow>What happens next</Eyebrow>
              <Ticks
                items={[
                  'We reply by email to arrange a time.',
                  'We visit your office in Kathmandu, or meet online.',
                  'We walk through a synthetic student file, and show the compliance board.',
                  'If it fits, we agree a 30-day pilot and the measure it must meet.',
                ]}
              />
            </div>
            <p className="fine">
              Until the product is ready, demos use synthetic data. Never send us a real student’s
              documents.
            </p>
          </aside>
        </div>
      </section>
    </>
  );
}
