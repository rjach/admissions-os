import { SpikeArt } from '@/components/page-art';
import { PageHead, Ticks } from '@/components/ui';
import { CHANGELOG } from '@/content/changelog';
import { formatDate } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/changelog');

export default function ChangelogPage() {
  return (
    <>
      <PageHead
        eyebrow="What is new"
        title="What is new."
        lede="Newest first. Only what you can use today."
        art={<SpikeArt />}
      />
      <section className="section">
        <div className="wrap">
          {CHANGELOG.map((entry) => (
            <article key={`${entry.date}-${entry.title}`} className="changelog-entry">
              <p className="mono fine">
                <time dateTime={entry.date}>{formatDate(entry.date)}</time>
              </p>
              <div className="stack">
                <h2 className="heading">{entry.title}</h2>
                <Ticks items={entry.items} />
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
