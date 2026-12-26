import type { Metadata } from 'next';
import { HangingList } from '@/components/ui/HangingList';
import { uiSurfaces } from '@/lib/ui-surfaces';
import Image from 'next/image';
import Link from 'next/link';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { SERVICE_EMAILS } from '@/data/serviceEmails';
import { SITE_LEGAL_NAME } from '@/lib/seo/site-identity';
import { canonicalSiteUrl } from '@/lib/site-url';

const APP_URL = 'https://mail.libereal.cn';
const INFO_EMAIL = 'info@libereal.cn';
const DESCRIPTION = 'LIBEREAL MAIL 是 Libereal 内部使用的邮件管理系统，由南京天放生物科技有限公司运营。Google 登录只用于核验身份。';

export const metadata: Metadata = {
  title: 'LIBEREAL MAIL',
  description: DESCRIPTION,
  alternates: {
    canonical: canonicalSiteUrl('/mail'),
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  openGraph: {
    title: 'LIBEREAL MAIL',
    description: DESCRIPTION,
    url: canonicalSiteUrl('/mail'),
  },
};

export default function MailBrandPage() {
  return (
    <div className={`${uiSurfaces.servicePage} flex min-h-screen flex-col`}>
      <AdaptiveHeader />
      <main id="page-top" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-6 sm:px-6 lg:px-8">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: 'LIBEREAL MAIL' }]} />

        <header className="mb-8 border-b border-[var(--brand-color-border)] pb-6">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-1">
              <Image
                src="/brand/libereal-mail-logo.svg"
                alt="LIBEREAL"
                width={64}
                height={64}
                priority
              />
            </div>
            <div className="min-w-0">
              <p className={`mb-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>内部应用与 Google 登录说明</p>
              <h1 className="text-[var(--brand-color-text)] text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">LIBEREAL MAIL</h1>
              <p className={`mt-2 max-w-2xl text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
                {DESCRIPTION}
              </p>
            </div>
          </div>
        </header>

        <article className={`${uiSurfaces.panelStrong} divide-y divide-[var(--brand-color-border)] rounded-brand-lg [overflow-wrap:anywhere] [&_p]:leading-[1.75] [&_strong]:font-medium`}>
          <section className="p-6 sm:p-8">
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">应用说明</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              LIBEREAL MAIL 是 Libereal 内部使用的邮件管理系统，由{SITE_LEGAL_NAME}运营。本页无需登录即可阅读，用于说明该应用的用途，以及 Google 登录会访问哪些数据。
            </p>
          </section>

          <section className="p-6 sm:p-8">
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">Google 登录</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              Google 登录只用于核验用户身份。访问的数据为姓名、电子邮件地址和 Google 账号标识，对应 openid、email、profile 范围。
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>姓名</>,
              <>电子邮件地址</>,
              <>Google 账号标识（openid、email、profile）</>,
            ]} />
          </section>

          <section className="p-6 sm:p-8">
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">数据用途</h2>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>上述信息只用于确认登录者身份</>,
              <>不用于广告</>,
              <>不共享，也不出售</>,
            ]} />
          </section>

          <section className="p-6 sm:p-8">
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">应用与政策</h2>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>
                打开 LIBEREAL MAIL：
                <a href={APP_URL} className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`} rel="noopener noreferrer">
                  {APP_URL}
                </a>
              </>,
              <>
                <Link href="/privacy" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>隐私政策</Link>
              </>,
              <>
                <Link href="/terms" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>网站使用条款</Link>
              </>,
            ]} />
          </section>

          <section className="p-6 sm:p-8">
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">联系方式</h2>
            <div className="rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-5 space-y-2 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
              <p><strong>公司名称：</strong>{SITE_LEGAL_NAME}</p>
              <p><strong>地址：</strong>南京市雨花台区西善桥南路108号</p>
              <p>
                <strong>邮箱：</strong>
                <a href={`mailto:${INFO_EMAIL}`} className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>{INFO_EMAIL}</a>
              </p>
              <p>
                <strong>支持邮箱：</strong>
                <a href={`mailto:${SERVICE_EMAILS.support}`} className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>{SERVICE_EMAILS.support}</a>
              </p>
              <p>
                <strong>隐私与法律事务：</strong>
                <a href={`mailto:${SERVICE_EMAILS.legal}`} className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>{SERVICE_EMAILS.legal}</a>
              </p>
            </div>
          </section>

          <section lang="en" className="p-6 sm:p-8">
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">English</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              LIBEREAL MAIL is the email management system used internally by Libereal. It is operated by {SITE_LEGAL_NAME}. Google sign-in is used only to verify user identity.
            </p>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              Data accessed: name, email address, and Google account identifier (openid, email, and profile scopes). This data is not used for advertising and is not shared or sold.
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>
                App:{' '}
                <a href={APP_URL} className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`} rel="noopener noreferrer">{APP_URL}</a>
              </>,
              <>
                <Link href="/privacy" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>Privacy Policy</Link>
              </>,
              <>
                <Link href="/terms" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>Terms</Link>
              </>,
              <>
                Contact: {INFO_EMAIL}, {SERVICE_EMAILS.support}, {SERVICE_EMAILS.legal}
              </>,
            ]} />
          </section>
        </article>
        <a href="#page-top" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} mt-6 inline-flex min-h-[44px] items-center`}>
          返回页首
        </a>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
