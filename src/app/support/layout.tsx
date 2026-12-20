import type { Metadata } from 'next';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const revalidate = 3600;

export const metadata: Metadata = buildSeoPageMetadata({
  title: '实验技术支持、操作指南与常见问题解答',
  description:
    '获取 LIBEREAL 生物实验技术支持，涵盖抗体与试剂选型建议、标准实验方案、缓冲液配制方法、科研计算工具与高频实验问题排查指南。',
  path: '/support',
});

export default function SupportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
