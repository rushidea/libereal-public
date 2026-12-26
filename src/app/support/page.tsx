import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, LifeBuoy } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { uiSurfaces } from '@/lib/ui-surfaces';

type SupportPageProps = {
  searchParams: Promise<{
    tab?: string | string[];
    calculator?: string | string[];
  }>;
};

type SupportHubGroup = {
  id: string;
  label: string;
  items: { id: string; label: string; description: string; href: string }[];
};

const SUPPORT_HUB_GROUPS: readonly SupportHubGroup[] = [
  {
    id: 'research-tools',
    label: '研究工具',
    items: [
      {
        id: 'calculators',
        label: '科研计算工具',
        description: '稀释、配制、离心、核酸、SDS-PAGE、PCR 等 20 款移动端小工具',
        href: '/research-tools/calculators',
      },
      {
        id: 'spectra',
        label: '荧光光谱查看器',
        description: '激发发射波长曲线与激光滤光片通道搭配参考',
        href: '/research-tools/spectra',
      },
      {
        id: 'cd-markers',
        label: 'CD 分子标志物查询',
        description: '按 CD 编号、别名与免疫细胞谱系快速检索',
        href: '/research-tools/cd-markers',
      },
      {
        id: 'public-tools',
        label: '公共工具与分析软件',
        description: '按学科整理的开源生信、图像分析与数据库导航',
        href: '/public-tools',
      },
    ],
  },
  {
    id: 'resources',
    label: '资源中心',
    items: [
      {
        id: 'scenes',
        label: '应用与场景工作台',
        description: '覆盖 WB、ELISA、IHC、流式等 20 个实验全流程指南',
        href: '/scenes',
      },
      {
        id: 'protocols',
        label: '标准实验方法',
        description: '分学科整理的湿实验操作步骤与关键避坑要点',
        href: '/protocols',
      },
      {
        id: 'buffers',
        label: '常用缓冲液配制',
        description: 'PBS、TBST、RIPA、TAE 等配方与任意体积换算',
        href: '/protocols?tab=buffers',
      },
    ],
  },
  {
    id: 'academic',
    label: '学术与答疑',
    items: [
      {
        id: 'faq',
        label: '实验常见问题与排查',
        description: '高背景、弱信号、条带拖尾等典型异常排查表',
        href: '/faq',
      },
      {
        id: 'journals',
        label: '期刊论文速递',
        description: '最新生物医药权威期刊精选论文摘要与原文入口',
        href: '/academic-support/journals',
      },
      {
        id: 'articles',
        label: '服务号科普文章',
        description: '实验室技术科普专栏与常见故障排查指南',
        href: '/academic-support/articles',
      },
      {
        id: 'trends',
        label: '前沿研究热点专题',
        description: '生命科学与医学前沿方向方法学综述',
        href: '/research/trends',
      },
    ],
  },
  {
    id: 'help-contact',
    label: '帮助与联系',
    items: [
      {
        id: 'help',
        label: '帮助与采购支持',
        description: '订购流程、对公转账、开票与账号常见问题',
        href: '/help',
      },
      {
        id: 'contact',
        label: '联系技术顾问',
        description: '一对一实验选型、批次质检报告与机构采购咨询',
        href: '/contact',
      },
    ],
  },
];

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SupportPage({ searchParams }: SupportPageProps) {
  const params = await searchParams;
  const tab = firstParam(params.tab);
  const calculator = firstParam(params.calculator);

  if (tab === 'calculators') {
    redirect(
      calculator
        ? `/research-tools/calculators?calculator=${encodeURIComponent(calculator)}`
        : '/research-tools/calculators',
    );
  }
  if (tab === 'spectra') {
    redirect('/research-tools/spectra');
  }
  if (tab === 'cd-markers') {
    redirect('/research-tools/cd-markers');
  }
  if (tab === 'buffers') {
    redirect('/protocols?tab=buffers');
  }
  if (tab === 'protocols') {
    redirect('/protocols');
  }
  if (tab === 'faqs') {
    redirect('/faq');
  }

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pt-8 lg:pb-12">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '实验与支持' }]} />

        <header className="mb-8 flex items-start gap-4 border-b border-[var(--brand-color-border)] pb-6">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] ${uiSurfaces.textInteractive}`}
          >
            <LifeBuoy className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h1
              className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
            >
              实验与支持
            </h1>
            <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              按研究工具、实验资源与技术答疑直达所需服务。
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
          {SUPPORT_HUB_GROUPS.map((group) => (
            <section
              key={group.id}
              className={`flex h-full flex-col gap-3 rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panel}`}
            >
              <h2
                className={`border-b border-[var(--brand-color-border)] pb-2.5 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}
              >
                {group.label}
              </h2>
              <div className="flex flex-col">
                {group.items.map((item) => (
                  <Link
                    key={item.id}
                    href={item.href}
                    className={`group flex min-h-[44px] items-center justify-between gap-3 border-b border-[var(--brand-color-border-secondary)] py-3 last:border-b-0 ${uiSurfaces.focusRing}`}
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span
                        className={`text-[length:var(--type-body)] font-medium transition-colors group-hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.titleText}`}
                      >
                        {item.label}
                      </span>
                      <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                        {item.description}
                      </span>
                    </span>
                    <ArrowRight
                      className={`h-4 w-4 shrink-0 opacity-75 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 ${uiSurfaces.textInteractive}`}
                      aria-hidden="true"
                    />
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
