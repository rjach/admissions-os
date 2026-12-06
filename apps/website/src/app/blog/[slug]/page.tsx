import { type Metadata } from 'next';
import { articleMetadata, articleParams, ArticleView } from '@/components/article-pages';

interface Props {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return articleParams('blog');
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return articleMetadata('blog', (await params).slug);
}

export default async function BlogPostPage({ params }: Props) {
  return <ArticleView kind="blog" slug={(await params).slug} />;
}
