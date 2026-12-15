import { KeyValueList } from '@/components/ui/KeyValueList';
import type { Metadata } from 'next';
import { HangingList } from '@/components/ui/HangingList';
import { uiSurfaces } from '@/lib/ui-surfaces';
import SiteFooter from '@/components/SiteFooter';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { canonicalSiteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: '隐私政策',
  description: 'LIBEREAL 隐私政策，说明我们如何收集、使用及保护您的个人信息。',
  alternates: {
    canonical: canonicalSiteUrl('/privacy'),
  },
};

export default function PrivacyPage() {
  return (
    <div className={`${uiSurfaces.servicePage} flex min-h-screen flex-col`}>
      <AdaptiveHeader />
      <main id="page-top" tabIndex={-1} className="mx-auto w-full max-w-[736px] flex-1 px-4 pb-16 pt-8 sm:px-8 sm:pt-12">
        <div className="mb-4">
          <Link href="/" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-2`}>
            <ArrowLeft aria-hidden="true" className="size-4" /> 返回首页
          </Link>
        </div>
        <h1 className="text-[var(--brand-color-text)] mb-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">隐私政策</h1>
        <p className="mb-8 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">更新日期：2025年1月1日</p>

        <article className={`${uiSurfaces.panel} space-y-8 p-4 [overflow-wrap:anywhere] [&_p]:leading-[1.75] [&_strong]:font-medium sm:space-y-10 sm:p-8`}>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">一、信息收集</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              当您注册账户、提交询价或下单时，我们可能收集您的以下信息：
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>姓名、公司名称、职位</>,
              <>电子邮件地址、电话号码</>,
              <>收货/实验室地址</>,
              <>账单信息（仅用于交易处理，不存储完整信用卡信息）</>,
              <>实验需求、询价产品信息</>,
              <>IP 地址、浏览器类型、访问时间（服务器日志）</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">二、信息使用</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              我们收集的信息仅用于以下目的：
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>处理询价、订单及相关客户服务</>,
              <>发送订单确认、发货通知、技术支持回复</>,
              <>产品推荐与优惠信息推送（您可随时退订）</>,
              <>网站功能改进与安全监控</>,
              <>遵守法律法规要求</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">三、信息保存</h2>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>账户信息：保留至您注销账户后 24 个月</>,
              <>订单记录：保留至少 3 年（税务合规要求）</>,
              <>通信记录：保留 12 个月</>,
              <>服务器日志：保留 30 天</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">四、信息共享</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              未经您同意，我们不会向第三方出售或出租您的个人信息。以下情况除外：
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>向供应商/分销商转发询价，以完成产品采购</>,
              <>向物流合作方提供收货信息</>,
              <>支付网关处理交易（符合 PCI DSS 标准）</>,
              <>法律法规要求（公安、法院、监管机构）</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">五、信息保护</h2>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>全站 HTTPS 加密传输</>,
              <>账户密码 bcrypt 加密存储</>,
              <>数据库访问权限严格管控</>,
              <>定期安全漏洞扫描与修复</>,
              <>员工访问日志审计</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">六、您的权利</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              根据《个人信息保护法》，您享有以下权利：
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <><strong>知情权：</strong>了解我们如何收集、使用您的信息</>,
              <><strong>访问权：</strong>登录账户查看您的个人信息</>,
              <><strong>更正权：</strong>更正不准确的个人信息</>,
              <><strong>删除权：</strong>要求删除您的账户及相关数据</>,
              <><strong>撤回同意：</strong>随时撤回Cookie授权（见下方说明）</>,
              <><strong>投诉权：</strong>向有关监管机构投诉</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">七、Cookie 政策</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              我们使用 Cookie 和类似技术来改善用户体验：
            </p>
            <div className="space-y-2">
              <div className="bg-[var(--brand-color-bg-subtle)] rounded-lg p-4">
                <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">必要 Cookie</p>
                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-tertiary)]">用于维持登录状态、购物车功能、 session 安全。不可关闭。</p>
              </div>
              <div className="bg-[var(--brand-color-bg-subtle)] rounded-lg p-4">
                <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">功能 Cookie</p>
                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-tertiary)]">记住语言偏好、显示设置。您可通过浏览器设置关闭。</p>
              </div>
              <div className="bg-[var(--brand-color-bg-subtle)] rounded-lg p-4">
                <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">分析 Cookie</p>
                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-tertiary)]">帮助我们了解访客行为以改进网站。也可通过浏览器关闭。</p>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">八、未成年人信息</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              我们不向 18 岁以下未成年人提供服务，也不故意收集其个人信息。如家长或监护人发现未成年人注册了账户，请联系我们（legal@libereal.cn）予以删除。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">九、政策更新</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              我们可能不时更新本隐私政策。重大变更将在网站显著位置发布通知。建议您定期查阅。
            </p>
          </section>

          <section id="libereal-mail">
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">十、LIBEREAL MAIL 与 Google 用户数据</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              LIBEREAL MAIL（<a href="https://mail.libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>https://mail.libereal.cn</a>）是南京天放生物科技有限公司为 Libereal 内部使用而运营的邮件管理系统。应用说明见 <Link href="/mail" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>LIBEREAL MAIL 主页</Link>。用户可以使用 Google 账号登录，该登录只用于核验身份。
            </p>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              通过 Google 登录访问的用户数据限于 openid、email、profile 范围：
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75] mb-3" items={[
              <>姓名</>,
              <>电子邮件地址</>,
              <>Google 账号标识</>,
            ]} />
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">这些数据的用途如下：</p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75] mb-3" items={[
              <>确认登录者身份，并将其与内部邮件账户对应</>,
              <>不用于广告，包括个性化广告、再营销或基于兴趣的广告</>,
              <>不出售、不出租，也不向第三方共享；法律要求或提供本服务所必需的处理除外</>,
            ]} />
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">保存期限与删除：</p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75] mb-3" items={[
              <>姓名、电子邮件地址和 Google 账号标识，在该人员持有内部 LIBEREAL MAIL 账户期间保留</>,
              <>账户关闭后，或我们核实删除请求后，相关 Google 用户数据在 30 日内删除或做匿名化处理；法律要求保留的除外</>,
              <>删除请求请发送至 <a href="mailto:legal@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>legal@libereal.cn</a>，并注明 Google 账号邮箱。我们会先核实身份，再删除并回复处理结果</>,
            ]} />
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-3">
              我们遵守 Google API Services User Data Policy，包括其中的 Limited Use 要求：
            </p>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>Google 用户数据只用于向用户提供或改进 LIBEREAL MAIL 中面向用户的身份核验功能，或用于该政策允许的安全与合规用途</>,
              <>不将 Google 用户数据用于广告</>,
              <>不向第三方出售 Google 用户数据</>,
              <>不向第三方传输 Google 用户数据，除非为提供或改进上述用户可见功能所必需、为遵守适用法律、在合并或收购中已向用户说明，或已获得用户明确同意</>,
              <>不允许人工读取 Google 用户数据，除非已获得用户明确同意、为调查滥用或安全问题、为遵守适用法律，或数据已汇总用于内部运营且无法识别个人</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">十一、联系我们</h2>
            <KeyValueList className="space-y-2 rounded-[var(--brand-border-radius)] bg-[var(--brand-color-bg-subtle)] p-4 sm:p-5" items={[
              { label: <>公司名称：</>, value: <>南京天放生物科技有限公司</> },
              { label: <>地址：</>, value: <>南京市雨花台区西善桥南路108号</> },
              { label: <>电子邮件：</>, value: <>legal@libereal.cn</> },
              { label: <>ICP备案号：</>, value: <>苏ICP备2026025232号</> },
              { label: <>公安机关备案号：</>, value: <>苏公网安备32011402012523号</> },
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
