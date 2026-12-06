import Link from 'next/link';
import { CardLink, Chip, Eyebrow, PageHead } from '@/components/ui';
import { TOOLS } from '@/content/tools';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/tools');

export default function ToolsPage() {
  const available = TOOLS.filter((tool) => tool.available);
  const comingSoon = TOOLS.filter((tool) => !tool.available);

  return (
    <>
      <PageHead
        eyebrow="Free tools"
        title="Small tools that do one job well."
        lede="No account, no uploads, no identity numbers. They run in your browser and send nothing to us. Figures come from our country packs, with their sources and dates."
      />
      <section className="section">
        <div className="wrap stack-lg">
          <div className="cards cards-3">
            {available.map((tool) => (
              <Link key={tool.slug} href={`/tools/${tool.slug}`} className="card">
                <Chip tone="ok">{tool.audience}</Chip>
                <h2 className="subheading">{tool.name}</h2>
                <p className="small muted">{tool.summary}</p>
                <CardLink>Open</CardLink>
              </Link>
            ))}
          </div>

          <div className="section-head">
            <Eyebrow>Coming soon</Eyebrow>
            <h2 className="heading">Waiting on a fact we have not yet confirmed.</h2>
            <p className="muted">
              A tool with a wrong number is worse than no tool. Each of these says what it needs
              first. No dates are promised.
            </p>
          </div>
          <div className="cards cards-3">
            {comingSoon.map((tool) => (
              <article key={tool.slug} className="card card-muted">
                <Chip>Coming soon</Chip>
                <h3 className="subheading">{tool.name}</h3>
                <p className="small muted">{tool.summary}</p>
                <p className="fine">Waiting on: {tool.waitingOn}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
