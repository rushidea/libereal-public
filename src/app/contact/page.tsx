import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BookOpen, Mail, MessageCircle } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { StatusDot } from '@/components/ui';
import { SERVICE_EMAILS } from '@/data/serviceEmails';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '联系我们：产品咨询、技术支持与商务合作',
  description:
    '联系 LIBEREAL 生物试剂采购平台，获取产品货号询价、实验技术支持、订单履约协助与供应商直供合作对接。服务邮箱 support@libereal.cn，工作日快速响应。',
  path: '/contact',
});

const SELF_SERVICE_LINKS = [
  {
    href: '/research-tools',
    title: '研究工具',
    desc: '实验计算器、荧光光谱、CD 分子与公共分析软件',
  },
  {
    href: '/help',
    title: '帮助与常见问题',
    desc: '下单结算、开票报销与售后说明',
  },
  {
    href: '/inquiry',
    title: '批量询价单',
    desc: '提交多货号清单获取正式报价',
  },
];

export default function ContactPage() {
  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-4 sm:px-6 lg:pb-12">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '联系我们' }]} />

        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-4 pt-1">
          <h1 className="libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)] sm:text-[length:var(--type-display)]">
            联系我们
          </h1>
          <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
            产品咨询、技术支持与商务合作
          </p>
        </header>

        <section aria-label="联系渠道" className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          <article className={`${uiSurfaces.panel} flex flex-col justify-between rounded-brand-lg p-5 sm:p-6`}>
            <div>
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]">
                  <Mail className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">电子邮件</h2>
              </div>
              <a
                href={`mailto:${SERVICE_EMAILS.support}`}
                className={`inline-flex min-h-[44px] items-center break-all text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                {SERVICE_EMAILS.support}
              </a>
              <p className={`mt-1 text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>24 小时内回复</p>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--brand-color-border)] pt-3 text-[length:var(--type-card-meta)]">
              <span className={uiSurfaces.textSecondary}>商务合作</span>
              <a
                href={`mailto:${SERVICE_EMAILS.sales}`}
                className={`inline-flex min-h-[44px] items-center break-all font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                {SERVICE_EMAILS.sales}
              </a>
            </div>
          </article>

          <article className={`${uiSurfaces.panel} flex flex-col justify-between rounded-brand-lg p-5 sm:p-6`}>
            <div>
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]">
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">微信公众号</h2>
              </div>
              <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">搜索：天放生物</p>
              <p className={`mt-1 text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>获取最新产品与优惠信息</p>
            </div>
            <div className="mt-4 border-t border-[var(--brand-color-border)] pt-3">
              <StatusDot label="支持产品货号查询与订单对接" tone="success" />
            </div>
          </article>

          <article className={`${uiSurfaces.panel} flex flex-col justify-between rounded-brand-lg p-5 sm:p-6`}>
            <div>
              <div className="mb-4 flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">小红书</h2>
              </div>
              <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">搜索：天放生物试剂</p>
              <p className={`mt-1 text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>实验技巧与产品使用分享</p>
            </div>
            <div className="mt-4 border-t border-[var(--brand-color-border)] pt-3">
              <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>持续更新一线实验操作经验</p>
            </div>
          </article>
        </section>

        <section className={`${uiSurfaces.panel} mb-6 rounded-brand-lg px-6 py-4`}>
          <p className={`text-[length:var(--type-card-body)] leading-[1.7] ${uiSurfaces.textSecondary}`}>
            如需紧急联系或大额询价，请发送邮件至{' '}
            <a
              href={`mailto:${SERVICE_EMAILS.support}`}
              className={`font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
            >
              {SERVICE_EMAILS.support}
            </a>
            。我们重视每一位客户的反馈，期待与您合作。
          </p>
        </section>

        <section aria-label="自助服务入口">
          <h2 className="mb-3 text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">
            自助服务入口
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {SELF_SERVICE_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`${uiSurfaces.panel} group flex min-h-[44px] items-center justify-between gap-3 rounded-brand-lg px-5 py-4 transition-colors hover:border-[var(--brand-color-primary)] ${uiSurfaces.focusRing}`}
              >
                <div className="min-w-0">
                  <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">
                    {item.title}
                  </p>
                  <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>
                    {item.desc}
                  </p>
                </div>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--brand-color-text-secondary)] transition-colors group-hover:text-[var(--brand-color-text-interactive)]"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </div>
        </section>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
