import type { Metadata } from 'next';
import { HangingList } from '@/components/ui/HangingList';
import { uiSurfaces } from '@/lib/ui-surfaces';
import SiteFooter from '@/components/SiteFooter';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: 'Cookie 政策与浏览器偏好设置说明',
  description:
    'LIBEREAL Cookie 政策，说明本站如何出于登录会话维持、安全防护、界面主题偏好与设备适配等必要用途使用 Cookie 及浏览器本地存储技术。',
  path: '/cookies',
});

export default function CookiesPage() {
  return (
    <div className={`${uiSurfaces.servicePage} flex min-h-screen flex-col`}>
      <AdaptiveHeader />
      <main id="page-top" tabIndex={-1} className="mx-auto w-full max-w-[736px] flex-1 px-4 pb-16 pt-8 sm:px-8 sm:pt-12">
        <div className="mb-4">
          <Link href="/" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-2`}>
            <ArrowLeft aria-hidden="true" className="size-4" /> 返回首页
          </Link>
        </div>
        <h1 className="text-[var(--brand-color-text)] mb-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">Cookie 政策</h1>
        <p className="mb-8 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">更新日期：2026年12月17日</p>

        <article className={`${uiSurfaces.panel} space-y-8 p-4 [overflow-wrap:anywhere] [&_p]:leading-[1.75] [&_strong]:font-medium sm:space-y-10 sm:p-8`}>
          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">什么是 Cookie？</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              Cookie 是您访问网站时浏览器存储在您设备上的小型文本文件。LIBEREAL 仅使用维持站点正常登录、采购车状态与安全防刷所需的 Cookie 及浏览器本地存储，不部署广告营销追踪 Cookie。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">我们使用的 Cookie 类型</h2>
            <div className="space-y-3">
              {[
                { name: '必要 Cookie', desc: '维持网站核心功能所必需，包括用户登录会话（Session）、购物车状态、CSRF 及人机安全验证。此类 Cookie 无法关闭。', required: true },
                { name: '功能本地存储', desc: '记住您的日夜主题模式与界面筛选偏好，不用于跨站追踪或个人画像。可通过浏览器设置随时清除。', required: false },
              ].map(c => (
                <div key={c.name} className="bg-[var(--brand-color-bg-subtle)] rounded-lg p-4">
                  <div className="flex items-center gap-2 mb-1">
                    <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{c.name}</p>
                    {c.required && <span className="text-[length:var(--type-meta)] bg-[var(--brand-color-bg-muted)] text-[var(--brand-color-text-interactive)] px-2 py-0.5 rounded">不可关闭</span>}
                  </div>
                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-tertiary)]">{c.desc}</p>
                </div>
              ))}
            </div>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mt-3">
              声明：LIBEREAL 不在网站中使用 Google Analytics，也不使用用于个性化广告或跨站追踪的营销 Cookie。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">如何管理 Cookie？</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              您可以在浏览器设置中查看、管理或删除 Cookie：
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <><strong>Chrome：</strong>设置 → 隐私与安全 → Cookie</>,
              <><strong>Safari：</strong>偏好设置 → 隐私 → Cookie</>,
              <><strong>Firefox：</strong>选项 → 隐私与安全 → Cookie</>,
            ]} />
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-tertiary)] mt-3">
              注意：关闭必要 Cookie 将导致网站部分功能无法正常使用。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">第三方安全与验证技术</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              当您触发人机安全验证（Cloudflare Turnstile）或选择面向海外及具备访问条件用户的 Google 账号登录功能时，相应服务仅在必要限度内生成验证令牌或会话标识，不用作商业广告追踪。本站自有在线客服仅使用第一方必要会话标识（libereal_support_sid），不接入第三方客服追踪脚本。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">联系我们</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">如对本政策有疑问，请联系：<a href="mailto:legal@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>legal@libereal.cn</a></p>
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
