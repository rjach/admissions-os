import { type Metadata } from 'next';
import { articleMetadata, articleParams, ArticleView } from '@/components/article-pages';

interface Props {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return articleParams('guide');
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return articleMetadata('guide', (await params).slug);
}

export default async function GuidePage({ params }: Props) {
  return <ArticleView kind="guide" slug={(await params).slug} />;
}
