import type { Metadata } from 'next';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const revalidate = 3600;

export const metadata: Metadata = buildSeoPageMetadata({
  title: '生物试剂与实验耗材全量产品目录',
  description:
    '浏览 LIBEREAL 生物试剂与实验耗材全量产品目录，涵盖一抗、二抗、ELISA 试剂盒、蛋白与分子生物学试剂，支持按品牌、分类、应用及反应性多维筛选。',
  path: '/products/catalog',
});

export default function ProductsCatalogLayout({ children }: { children: React.ReactNode }) {
  return children;
}
