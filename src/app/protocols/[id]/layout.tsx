import type { Metadata } from 'next';
import JsonLd from '@/components/JsonLd';
import { getProtocolById } from '@/data/protocols-detail';
import { buildBreadcrumbListJsonLd, buildTechArticleJsonLd } from '@/lib/seo/json-ld';
import { canonicalSiteUrl } from '@/lib/site-url';

export const revalidate = 3600;

type LayoutProps = {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: LayoutProps): Promise<Metadata> {
  const { id } = await params;
  const protocol = getProtocolById(id);
  if (!protocol) {
    return { title: '方案未找到', robots: { index: false, follow: true } };
  }
  const canonicalUrl = canonicalSiteUrl(`/protocols/${protocol.id}`);
  return {
    title: protocol.title,
    description: protocol.description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: 'article',
      locale: 'zh_CN',
      url: canonicalUrl,
      title: protocol.title,
      description: protocol.description,
    },
    twitter: {
      card: 'summary_large_image',
      title: protocol.title,
      description: protocol.description,
    },
  };
}

export default async function ProtocolDetailLayout({ children, params }: LayoutProps) {
  const { id } = await params;
  const protocol = getProtocolById(id);
  if (!protocol) {
    return children;
  }

  return (
    <>
      <JsonLd
        data={buildTechArticleJsonLd({
          headline: protocol.title,
          description: protocol.description,
          canonicalPath: `/protocols/${protocol.id}`,
          articleSection: protocol.category,
        })}
      />
      <JsonLd
        data={buildBreadcrumbListJsonLd([
          { name: '首页', path: '/' },
          { name: '实验方案库', path: '/protocols' },
          { name: protocol.title, path: `/protocols/${protocol.id}` },
        ])}
      />
      {children}
    </>
  );
}
