import type { Metadata } from 'next';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const revalidate = 3600;

export const metadata: Metadata = buildSeoPageMetadata({
  title: '采购帮助中心：下单、付款、发票与售后指南',
  description:
    '查看 LIBEREAL 生物试剂采购全流程帮助说明，包括账号注册审核、在线询价与下单、对公转账与付款方式、冷链发货说明、发票开具及售后处理流程。',
  path: '/help',
});

export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return children;
}
