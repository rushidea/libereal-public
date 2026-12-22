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
    'LIBEREAL Cookie 政策，完整列明本站为维持登录会话、安全验证、设备适配、自有在线客服及界面偏好所必需的 Cookie 与浏览器本地存储清单及有效期。',
  path: '/cookies',
});

const STORAGE_ITEMS = [
  {
    category: '身份认证与安全会话 Cookie',
    name: 'authjs.session-token / __Secure-authjs.session-token、CSRF 与 MFA/微信扫码临时挑战 Cookie',
    purpose: '维持登录会话、防范跨站请求伪造（CSRF）、完成双因素验证与微信扫码登录绑定校验（不可关闭）',
    duration: '会话级或登录有效期内',
  },
  {
    category: '设备适配 Cookie',
    name: 'device-type',
    purpose: '识别桌面端或移动端访问，以优化页面响应布局与图片加载策略',
    duration: '30 天',
  },
  {
    category: '自有在线客服 Cookie',
    name: 'libereal_support_sid（HttpOnly）',
    purpose: '维持本站自有在线客服会话连续性，不向第三方客服平台传输数据',
    duration: '30 天',
  },
  {
    category: '客服人机校验 Cookie',
    name: 'libereal_support_verified',
    purpose: '记录未登录访客已完成安全校验，避免 24 小时内重复验证',
    duration: '24 小时',
  },
  {
    category: '功能本地存储（localStorage）',
    name: 'theme、购物车与心愿单缓存、目录视图偏好、libereal_support_sound_muted 等',
    purpose: '记住日夜主题切换、未提交的购物车/心愿单状态、浏览模式及客服提示音开关，不用于跨站追踪',
    duration: '长期保留，直到用户手动清除',
  },
  {
    category: '会话临时存储（sessionStorage）',
    name: '结账、询价接受与售后提交防重复状态',
    purpose: '防止网络波动导致重复提交订单、询价或售后申请',
    duration: '当前浏览器标签页关闭后失效',
  },
];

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
        <p className="mb-8 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">更新日期：2026年12月21日</p>

        <article className={`${uiSurfaces.panel} space-y-8 p-4 [overflow-wrap:anywhere] [&_p]:leading-[1.75] [&_strong]:font-medium sm:space-y-10 sm:p-8`}>
          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">什么是 Cookie 与本地存储？</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              Cookie 及浏览器本地存储（localStorage / sessionStorage）是您访问网站时浏览器存储在设备上的小型数据记录。LIBEREAL 仅使用维持登录态、安全防刷、设备适配、自有在线客服及界面偏好所必需的技术，不部署广告营销追踪 Cookie。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">我们使用的 Cookie 与本地存储清单</h2>
            <div className="overflow-x-auto rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)]">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)]">
                    <th className={`px-3 py-2 font-medium ${uiSurfaces.titleText}`}>类别</th>
                    <th className={`px-3 py-2 font-medium ${uiSurfaces.titleText}`}>名称 / 键名</th>
                    <th className={`px-3 py-2 font-medium ${uiSurfaces.titleText}`}>用途说明</th>
                    <th className={`px-3 py-2 font-medium whitespace-nowrap ${uiSurfaces.titleText}`}>典型有效期</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--brand-color-border)]">
                  {STORAGE_ITEMS.map((item) => (
                    <tr key={item.category}>
                      <td className={`px-3 py-2 align-top font-medium ${uiSurfaces.titleText}`}>{item.category}</td>
                      <td className={`px-3 py-2 align-top text-xs leading-relaxed ${uiSurfaces.textSecondary}`}>{item.name}</td>
                      <td className={`px-3 py-2 align-top leading-relaxed ${uiSurfaces.textSecondary}`}>{item.purpose}</td>
                      <td className={`px-3 py-2 align-top whitespace-nowrap ${uiSurfaces.textSecondary}`}>{item.duration}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mt-3">
              声明：LIBEREAL 不在网站中使用 Google Analytics，也不使用用于个性化广告或跨站追踪的营销 Cookie。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">如何管理 Cookie 与本地存储？</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              您可以在浏览器设置中查看、管理或删除 Cookie 与本地存储数据：
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <><strong>Chrome：</strong>设置 → 隐私与安全 → Cookie 和其他网站数据</>,
              <><strong>Safari：</strong>设置 / 偏好设置 → 隐私 → 管理网站数据</>,
              <><strong>Firefox：</strong>设置 → 隐私与安全 → Cookie 和网站数据</>,
            ]} />
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-tertiary)] mt-3">
              注意：关闭必要 Cookie 将导致登录、下单、安全校验或在线客服等核心功能无法正常使用。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">第三方安全与授权登录技术</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              当您触发人机安全验证（Cloudflare Turnstile）或主动选择微信开放平台/小程序登录、面向海外及具备访问条件用户的 Google 账号登录功能时，相应服务仅在必要限度内生成验证令牌或授权标识，不用作商业广告追踪。本站自有在线客服仅使用第一方必要会话标识（libereal_support_sid），不接入第三方客服追踪脚本。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">联系我们</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">如对本政策有疑问，请联系：<a href="mailto:legal@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>legal@libereal.cn</a>。更多个人信息保护说明请查阅 <Link href="/privacy" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>《隐私政策》</Link>。</p>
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
