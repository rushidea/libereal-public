import type { Metadata } from 'next';
import Link from 'next/link';
import { Award, Heart, Mail, ShieldCheck, Users } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { StatusDot } from '@/components/ui';
import { SERVICE_EMAILS } from '@/data/serviceEmails';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '关于 LIBEREAL 与南京天放生物科技有限公司',
  description:
    '了解南京天放生物科技有限公司及 LIBEREAL 生物试剂采购平台，专注为科研工作者提供高品质抗体、ELISA 试剂盒、蛋白及分子生物学产品与技术支持。',
  path: '/about',
});

const VALUES = [
  {
    icon: ShieldCheck,
    title: '诚信为本',
    desc: '不夸大宣传，如实告知产品来源与质量情况，让客户每一分钱都花得明白。',
  },
  {
    icon: Heart,
    title: '服务至上',
    desc: '快速响应、专业建议、主动跟进，用服务建立信任，用信任赢得长期合作。',
  },
  {
    icon: Award,
    title: '质量优先',
    desc: '宁可放弃不合格的货源，也不让客户承担实验失败的风险。',
  },
];

export default function AboutPage() {
  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-4 sm:px-6 lg:pb-12">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '关于我们' }]} />

        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-4 pt-1">
          <h1 className="libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)] sm:text-[length:var(--type-display)]">
            关于我们
          </h1>
          <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
            南京天放生物科技有限公司
          </p>
        </header>

        <section className={`${uiSurfaces.panel} mb-5 rounded-brand-lg p-6 sm:p-7`}>
          <div className="mb-3 flex flex-wrap items-center gap-2.5">
            <StatusDot label="我们的故事" tone="success" />
          </div>
          <p className="max-w-[76ch] text-[length:var(--type-body)] leading-[1.75] text-[var(--brand-color-text-secondary)]">
            南京，六朝古都，高校林立。这里活跃着众多生命科学的科研力量，也正是这片人文气息浓厚的土壤，孕育了天放生物——一家专注于为科研工作者提供高品质生物试剂的供应商。
            团队成员深耕生命科学领域多年，深刻理解科研人员对试剂品质、交期和服务的严苛要求。
          </p>
          <p className="mt-3 max-w-[76ch] text-[length:var(--type-body)] leading-[1.75] text-[var(--brand-color-text-secondary)]">
            可靠的供应商是实验成功的第一道保障。我们只与原厂及授权代理商合作，产品来源可追溯、品质有保证。从抗体到蛋白、从试剂盒到实验室耗材，做好科研人员的后盾。
          </p>
        </section>

        <section aria-label="我们的价值观" className="mb-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          {VALUES.map(({ icon: Icon, title, desc }) => (
            <div key={title} className={`${uiSurfaces.panel} rounded-brand-lg p-5 sm:p-6`}>
              <div className="mb-3 flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">
                  {title}
                </h2>
              </div>
              <p className={`text-[length:var(--type-card-body)] leading-[1.65] ${uiSurfaces.textSecondary}`}>
                {desc}
              </p>
            </div>
          ))}
        </section>

        <section className={`${uiSurfaces.panel} mb-5 overflow-hidden rounded-brand-lg`}>
          <div className="border-b border-[var(--brand-color-border)] px-6 py-4">
            <h2 className="flex items-center gap-2 text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">
              <Users className="h-4 w-4 text-[var(--brand-color-text-secondary)]" aria-hidden="true" />
              我们的团队
            </h2>
            <p className={`mt-1 max-w-[76ch] text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}>
              我们的团队由具有生命科学背景的专业人员组成，核心成员均来自知名科研院所和生物公司。我们相信，只有真正懂实验的人，才能提供真正有价值的服务。
            </p>
          </div>
          <div className="grid grid-cols-1 divide-y divide-[var(--brand-color-border)] md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="px-6 py-5">
              <h3 className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">销售团队</h3>
              <p className={`mt-1.5 text-[length:var(--type-card-body)] leading-[1.65] ${uiSurfaces.textSecondary}`}>
                熟悉各类实验流程，能快速匹配客户需求与产品
              </p>
            </div>
            <div className="px-6 py-5">
              <h3 className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">技术支持团队</h3>
              <p className={`mt-1.5 text-[length:var(--type-card-body)] leading-[1.65] ${uiSurfaces.textSecondary}`}>
                具有实验经验，可提供方案咨询与问题解答
              </p>
            </div>
          </div>
        </section>

        <section className={`${uiSurfaces.panel} flex flex-col gap-4 rounded-brand-lg px-6 py-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]">
              <Mail className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>官方支持邮箱</p>
              <a
                href={`mailto:${SERVICE_EMAILS.support}`}
                className={`inline-flex min-h-[44px] items-center text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                {SERVICE_EMAILS.support}
              </a>
            </div>
          </div>
          <Link
            href="/contact"
            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-brand px-5 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}
          >
            联系我们
          </Link>
        </section>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
