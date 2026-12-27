import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import JsonLd from '@/components/JsonLd';
import { getProtocolById } from '@/data/protocols-detail';
import { buildBreadcrumbListJsonLd, buildTechArticleJsonLd } from '@/lib/seo/json-ld';
import { buildSeoPageMetadata, enrichSeoDescription } from '@/lib/seo/page-metadata';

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
  const description = enrichSeoDescription(
    protocol.description,
    `包含 ${protocol.steps.length} 步标准操作流程与关键注意事项，适用类别：${protocol.category}，预计耗时 ${protocol.duration}。LIBEREAL 实验方案库。`,
  );
  return buildSeoPageMetadata({
    title: protocol.title,
    description,
    path: `/protocols/${protocol.id}`,
    type: 'article',
  });
}

export default async function ProtocolDetailLayout({ children, params }: LayoutProps) {
  const { id } = await params;
  const protocol = getProtocolById(id);
  if (!protocol) {
    notFound();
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
          { name: '资源中心', path: '/resources' },
          { name: '标准实验方法', path: '/protocols' },
          { name: protocol.title, path: `/protocols/${protocol.id}` },
        ])}
      />
      {children}
    </>
  );
}
