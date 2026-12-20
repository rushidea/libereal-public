import type { Metadata } from 'next';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '实验方案库与常用缓冲液配方',
  description:
    '汇总 Western Blot、ELISA、PCR、细胞培养、免疫荧光与 miRNA 等标准生命科学实验操作指南、常用缓冲液配方与科研计算工具，支持在线检索、步骤核对与用量换算。',
  path: '/protocols',
});

export default function ProtocolsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
