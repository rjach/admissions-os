import { ArticleIndex } from '@/components/article-pages';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/guides');

export default function GuidesPage() {
  return (
    <ArticleIndex
      kind="guide"
      title="Guides to the rules that changed in 2026."
      lede="Each guide leads with the answer, shows its sources and the date we checked them, and changes when our country packs change."
    />
  );
}
