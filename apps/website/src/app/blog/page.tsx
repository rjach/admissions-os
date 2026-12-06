import { ArticleIndex } from '@/components/article-pages';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/blog');

export default function BlogPage() {
  return (
    <ArticleIndex
      kind="blog"
      title="Notes from building Admissions OS."
      lede="What we learn from consultancies in Kathmandu, and what we change because of it."
    />
  );
}
