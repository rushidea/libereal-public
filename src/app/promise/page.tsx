import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import Link from 'next/link';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { ArrowLeft, Shield, Truck, RefreshCw, Headphones, CheckCircle, Clock, BadgeCheck } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '正品保障、冷链履约与售后服务承诺',
  description:
    '了解 LIBEREAL 对生物试剂与实验耗材的原厂与授权渠道采购标准、供应商资质核验、温控储存与发货确认机制、质量问题响应及售后申诉处理承诺。',
  path: '/promise',
});

export default function PromisePage() {
  const promises = [
    {
      icon: Shield,
      title: '原厂与授权渠道正品保障',
      tileClass: 'bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]',
      points: [
        '所有产品均从原厂或授权代理商采购',
        '厂家提供且订单需要时，随货或另行协助提供原厂质检报告（CoA）及说明书',
        '批次可追溯，协助客户配合原厂核验',
      ],
    },
    {
      icon: BadgeCheck,
      title: '严格的供应商管理',
      tileClass: 'bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-interactive)]',
      points: [
        '定期评估供应商质量表现，不合格者予以淘汰',
        '按产品要求采取合理冷链温控措施，温度记录以承运服务和订单约定能够提供的范围为限',
        '接到质量问题反馈，第一时间协调厂家处理',
      ],
    },
    {
      icon: Truck,
      title: '交期承诺',
      tileClass: 'bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)]',
      points: [
        '支付宝订单付款确认后安排发货；对公转账、锐竞和喀斯玛订单在审核确认并占用授信额度后按约定发货',
        '现货产品通常在前述条件满足后 1–3 个工作日发出',
        '期货/定制产品注明预计交期，发生变化提前通知',
        '如有紧急科研进度需求，下单前可联系客服核实加急物流方案',
      ],
    },
    {
      icon: RefreshCw,
      title: '验收与售后保障',
      tileClass: 'bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-interactive)]',
      points: [
        '外观、数量、错发、运输破损或冷链温控异常：签收后 3 日内提供开箱与温控证据反馈',
        '隐蔽性质量问题：收货后 30 日内（且在原厂有效期内）凭规范储存记录与实验数据申诉',
        '机构用途采购的试剂除质量问题、错发、运输损坏或另有书面约定外，交付后原则上不接受无理由退换',
        '生活消费用途订单依法保留相应退货权利',
      ],
    },
    {
      icon: Headphones,
      title: '专业技术支持',
      tileClass: 'bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-interactive)]',
      points: [
        '实验方案咨询免费',
        '产品使用问题 24 小时内回复',
        '可协助预约原厂技术人员支持',
        '重点机构客户专人对接',
      ],
    },
    {
      icon: Clock,
      title: '客服响应承诺',
      tileClass: 'bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-interactive)]',
      points: [
        '工作时间（周一至周五 9:00–18:00）：4 小时内响应',
        '非工作时间：24 小时内回复',
        '紧急订单问题：优先处理',
        '跟进订单与售后处理进展',
      ],
    },
  ];

  return (
    <div className={`${uiSurfaces.servicePage} flex min-h-screen flex-col`}>
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10">
        <div className="mb-2 flex items-center gap-4">
          <Link href="/" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-1`}>
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> 返回首页
          </Link>
        </div>
        <div className="mb-10 text-center">
          <h1 className={`mb-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] ${uiSurfaces.titleText} libereal-heading-balance`}>我们的承诺</h1>
          <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>为科研工作者提供可信赖的生物试剂供应服务</p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {promises.map(({ icon: Icon, title, tileClass, points }) => (
            <div key={title} className={`${uiSurfaces.panel} rounded-brand-lg p-6`}>
              <div className="mb-4 flex items-center gap-3">
                <div className={`rounded-xl p-3 ${tileClass}`}>
                  <Icon aria-hidden="true" className="h-6 w-6" />
                </div>
                <h2 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>{title}</h2>
              </div>
              <ul className="space-y-2.5">
                {points.map((p) => (
                  <li key={p} className={`flex items-start gap-2.5 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
                    <CheckCircle aria-hidden="true" className={`mt-0.5 h-4 w-4 flex-shrink-0 ${uiSurfaces.textInteractive}`} />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className={`mt-8 rounded-brand-lg border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] p-6`}>
          <h3 className={`mb-3 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>服务监督</h3>
          <p className={`text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
            如您对我们的服务不满意，请第一时间联系我们。我们重视每一次反馈，并将持续改进。
            投诉邮箱：<a href="mailto:support@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>support@libereal.cn</a>；
            合规与隐私投诉：<a href="mailto:legal@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>legal@libereal.cn</a>。
          </p>
        </div>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
