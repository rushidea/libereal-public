import type { Metadata } from 'next';
import { connection } from 'next/server';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const revalidate = 3600;

export const metadata: Metadata = buildSeoPageMetadata({
  title: '合作品牌目录：进口与国产科研生物试剂品牌',
  description:
    'LIBEREAL 合作品牌一览，汇聚 Abcepta、Abcam、CST、Thermo Fisher、Proteintech、近岸蛋白等国内外生物试剂品牌，支持按品牌检索货号与在线询价。',
  path: '/brands',
});

export default async function BrandsLayout({ children }: { children: React.ReactNode }) {
  // The directory uses useSearchParams: render its heading on incoming requests.
  await connection();
  return children;
}
