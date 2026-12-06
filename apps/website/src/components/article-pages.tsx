import { type Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileText } from 'lucide-react';
import { articleBySlug, articlesOfKind, type Article } from '@/content/articles';
import { formatDate } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';
import { ArticleBody } from './article-body';
import { PackStatus } from './pack-facts';
import { ButtonLink, Chip, Eyebrow, PageHead } from './ui';

const KIND = {
  guide: { base: '/guides', label: 'Guides' },
  blog: { base: '/blog', label: 'Blog' },
} as const;

/** The list page for guides or blog posts, with an honest empty state. */
export function ArticleIndex({
  kind,
  title,
  lede,
}: {
  kind: Article['kind'];
  title: string;
  lede: string;
}) {
  const articles = articlesOfKind(kind);
  return (
    <>
      <PageHead eyebrow={KIND[kind].label} title={title} lede={lede} />
      <section className="section">
        <div className="wrap">
          {articles.length === 0 ? (
            <div className="empty">
              <FileText aria-hidden="true" />
              <h2 className="subheading">Nothing published yet</h2>
              <p className="small muted">
                We publish only what we can source and date. The first posts are being written.
              </p>
              <ButtonLink href="/guides" variant="secondary">
                Read the guides
              </ButtonLink>
            </div>
          ) : (
            <ul className="list-rows">
              {articles.map((article) => (
                <li key={article.slug}>
                  <Link href={`${KIND[kind].base}/${article.slug}`}>
                    <span className="fine">
                      {formatDate(article.publishedOn)} · For {article.audience.toLowerCase()}
                    </span>
                    <span className="subheading">{article.title}</span>
                    <span className="small muted">{article.description}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}

export function articleParams(kind: Article['kind']) {
  return articlesOfKind(kind).map((article) => ({ slug: article.slug }));
}

export function articleMetadata(kind: Article['kind'], slug: string): Metadata {
  return articleBySlug(kind, slug) ? pageMetadata(`${KIND[kind].base}/${slug}`) : {};
}

/** One guide or post, with its pack status beside it. */
export function ArticleView({ kind, slug }: { kind: Article['kind']; slug: string }) {
  const article = articleBySlug(kind, slug);
  if (!article) notFound();
  return (
    <>
      <header className="page-head ruled">
        <div className="wrap">
          <Eyebrow>
            <Link href={KIND[kind].base}>{KIND[kind].label}</Link>
          </Eyebrow>
          <h1 className="title">{article.title}</h1>
          <p className="lede">{article.description}</p>
          <div className="article-meta">
            <Chip>Published {formatDate(article.publishedOn)}</Chip>
            <Chip>For {article.audience.toLowerCase()}</Chip>
          </div>
        </div>
      </header>
      <section className="section">
        <div className="wrap two-col">
          <article>
            <ArticleBody blocks={article.body} />
          </article>
          <aside className="stack">
            <PackStatus pack={article.pack} />
            <p className="fine">
              Requirements and process only. No visa strategy and no predictions. Not legal advice.
            </p>
          </aside>
        </div>
      </section>
    </>
  );
}
