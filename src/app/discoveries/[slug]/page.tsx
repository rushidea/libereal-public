import { permanentRedirect } from 'next/navigation';

export default async function LegacyDiscoveriesArticleDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  permanentRedirect(`/academic-support/articles/${encodeURIComponent(slug)}`);
}
