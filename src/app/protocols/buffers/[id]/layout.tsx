import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import JsonLd from '@/components/JsonLd';
import { getBufferById } from '@/data/buffers-detail';
import { buildBreadcrumbListJsonLd, buildTechArticleJsonLd } from '@/lib/seo/json-ld';
import { canonicalSiteUrl } from '@/lib/site-url';

export const revalidate = 3600;

type LayoutProps = {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: LayoutProps): Promise<Metadata> {
  const { id } = await params;
  const buffer = getBufferById(id);
  if (!buffer) {
    return { title: '配方未找到', robots: { index: false, follow: true } };
  }
  const canonicalUrl = canonicalSiteUrl(`/protocols/buffers/${buffer.id}`);
  return {
    title: buffer.name,
    description: buffer.description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: 'article',
      locale: 'zh_CN',
      url: canonicalUrl,
      title: buffer.name,
      description: buffer.description,
    },
    twitter: {
      card: 'summary_large_image',
      title: buffer.name,
      description: buffer.description,
    },
  };
}

export default async function BufferDetailLayout({ children, params }: LayoutProps) {
  const { id } = await params;
  const buffer = getBufferById(id);
  if (!buffer) {
    notFound();
  }

  return (
    <>
      <JsonLd
        data={buildTechArticleJsonLd({
          headline: buffer.name,
          description: buffer.description,
          canonicalPath: `/protocols/buffers/${buffer.id}`,
          articleSection: buffer.category,
        })}
      />
      <JsonLd
        data={buildBreadcrumbListJsonLd([
          { name: '首页', path: '/' },
          { name: '实验方案库', path: '/protocols' },
          { name: '常用缓冲液配方', path: '/protocols?tab=buffers' },
          { name: buffer.name, path: `/protocols/buffers/${buffer.id}` },
        ])}
      />
      {children}
    </>
  );
}
