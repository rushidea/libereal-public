import type { Metadata } from 'next';
import JsonLd from '@/components/JsonLd';
import { experimentFaqCategories, experimentFaqItems } from '@/data/experiment-faqs';
import { buildFaqPageJsonLd } from '@/lib/seo/json-ld';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import FaqClient from './FaqClient';

export const revalidate = 3600;

export const metadata: Metadata = buildSeoPageMetadata({
  title: '生物实验常见问题与故障排查 FAQ',
  description:
    '系统整理细胞培养、Western Blot、ELISA、流式细胞术、免疫组织化学（IHC）与免疫沉淀（IP）实验中的高频故障原因、对照设置与实用排查办法。',
  path: '/faq',
});

export default function FaqPage() {
  return (
    <>
      <JsonLd data={buildFaqPageJsonLd(experimentFaqItems)} />
      <FaqClient categories={experimentFaqCategories} />
    </>
  );
}
