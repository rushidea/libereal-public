import type { Metadata } from 'next';
import SiteFooter from '@/components/SiteFooter';
import Breadcrumb from '@/components/Breadcrumb';
import OpenPlatformLegalDownloads from '@/components/legal/OpenPlatformLegalDownloads';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { ClipboardCheck, Plug, Truck, Award, Mail, Zap, Shield, Users, Package } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { canonicalSiteUrl } from '@/lib/site-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

const OPEN_PLATFORM_TITLE = '厂家直供合作与供应链对接';
const OPEN_PLATFORM_DESCRIPTION =
  'LIBEREAL 面向生物试剂原厂、品牌方及授权供应商开展自营采购合作，提供目录建档、规格参数协同、询价履约与合作文书下载。';
const OPEN_PLATFORM_URL = canonicalSiteUrl('/open-platform');

export const metadata: Metadata = {
  title: OPEN_PLATFORM_TITLE,
  description: OPEN_PLATFORM_DESCRIPTION,
  alternates: {
    canonical: OPEN_PLATFORM_URL,
  },
  openGraph: {
    type: 'website',
    locale: 'zh_CN',
    url: OPEN_PLATFORM_URL,
    title: OPEN_PLATFORM_TITLE,
    description: OPEN_PLATFORM_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: OPEN_PLATFORM_TITLE,
    description: OPEN_PLATFORM_DESCRIPTION,
  },
};

export default function OpenPlatformPage() {
  return (
    <div className={`min-h-screen flex flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader showNav={true} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '开放平台' }]} />
        <header className="mb-6 border-b border-[var(--brand-color-border)] pb-6 pt-1">
          <h1 className={`mb-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] ${uiSurfaces.titleText} libereal-heading-balance`}>
            厂家直供合作与供应链采购对接
          </h1>
          <p className={`max-w-3xl text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
            LIBEREAL 为南京天放生物科技有限公司自营科研试剂与仪器采购网站，不设第三方商家自助开店或交易撮合摊位。我们直接面向试剂原厂、品牌方及授权供应商开展正规自营采购合作，共建高质量生物科研供应链。
          </p>
        </header>

        <section className="mb-6">
          <div className={`${uiSurfaces.panelStrong} rounded-brand-lg p-6 sm:p-8`}>
            <div className="flex items-center gap-4 mb-6">
              <div className="libereal-icon-tile w-12 h-12 shrink-0 flex items-center justify-center rounded-brand bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]">
                <Truck size={22} />
              </div>
              <div>
                <h2 className={`text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>
                  厂家与品牌直供采购
                </h2>
                <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>自营直采，合规审核</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { icon: Zap, title: '直采供货', desc: '面向试剂厂家、品牌方与一级授权商建立长期自营采购合作' },
                { icon: Shield, title: '资质核验', desc: '合作前核验企业执照、品牌授权链路、生产及经营许可等资质材料' },
                { icon: Package, title: '目录建档', desc: '由运营团队协同整理产品货号、规格型号、包装单位与技术资料' },
                { icon: Award, title: '国产新锐支持', desc: '支持优质国产科研试剂与耗材品牌进入机构自营采购目录' },
              ].map((item, i) => (
                <div key={i} className="bg-[var(--brand-color-bg-subtle)] rounded-brand p-5 border border-[var(--brand-color-border)]">
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]">
                    <item.icon size={18} />
                  </div>
                  <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText} mb-1`}>{item.title}</h3>
                  <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} leading-relaxed`}>{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mb-6">
          <div className={`${uiSurfaces.panelStrong} rounded-brand-lg p-6 sm:p-8`}>
            <div className="flex items-center gap-4 mb-6">
              <div className="libereal-icon-tile w-12 h-12 shrink-0 flex items-center justify-center rounded-brand bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]">
                <Plug size={22} />
              </div>
              <div>
                <h2 className={`text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>
                  供应链目录信息协同
                </h2>
                <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>按书面采购协议开展商品参数维护与供货同步</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                { icon: Package, title: '产品目录', desc: '按合作方案核对商品目录、品牌分类、说明书及技术图谱资料' },
                { icon: Shield, title: '规格参数', desc: '统一货号、纯度规格、包装规格、适用场景与储运温控条件' },
                { icon: Zap, title: '供货周期', desc: '同步现货状态、期货周期、供应价格及批次质检报告（CoA）' },
              ].map((item, i) => (
                <div key={i} className="bg-[var(--brand-color-bg-subtle)] rounded-brand p-5 border border-[var(--brand-color-border)]">
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]">
                    <item.icon size={18} />
                  </div>
                  <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText} mb-1`}>{item.title}</h3>
                  <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} leading-relaxed`}>{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mb-6">
          <div className={`${uiSurfaces.panelStrong} rounded-brand-lg p-6 sm:p-8`}>
            <div className="flex items-center gap-4 mb-5">
              <div className="libereal-icon-tile w-12 h-12 shrink-0 flex items-center justify-center rounded-brand bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]">
                <ClipboardCheck size={22} />
              </div>
              <div>
                <h2 className={`text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>
                  询价履约协同
                </h2>
                <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>围绕报价、交期与售后质量跟踪形成稳定配合</p>
              </div>
            </div>

            <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary} leading-relaxed mb-4`}>
              达成自营采购合作后，双方依据书面供应商协议及采购订单约定开展报价确认、冷链发货衔接、质检档案交付与售后配合。
            </p>

            <div className="flex flex-wrap gap-2">
              {['询价报价确认', '货期与批次同步', '冷链温控履约', '质量追溯协同'].map((label) => (
                <span key={label} className={`rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3 py-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  {label}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="mb-6">
          <div className={`${uiSurfaces.panelStrong} rounded-brand-lg p-6 sm:p-8`}>
            <div className="flex items-center gap-4 mb-6">
              <div className="libereal-icon-tile w-12 h-12 shrink-0 flex items-center justify-center rounded-brand bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]">
                <Users size={22} />
              </div>
              <div>
                <h2 className={`text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>
                  合作接入流程
                </h2>
                <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>资质预审 → 协议签署 → 目录对接 → 采购结算</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { icon: Users, title: '商务对接', desc: '确认合作主体资格、授权范围、供货品类与对公结算条款' },
                { icon: Package, title: '目录核校', desc: '梳理标准化商品参数表、规格单位与安全技术说明书' },
                { icon: Shield, title: '资质归档', desc: '留存生产/经营许可、授权证明及产品质检报告备案' },
                { icon: Zap, title: '定期对账', desc: '按书面采购订单与月结/现结约定核对发票及对公付款' },
              ].map((item, i) => (
                <div key={i} className="bg-[var(--brand-color-bg-subtle)] rounded-brand p-5 border border-[var(--brand-color-border)]">
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]">
                    <item.icon size={18} />
                  </div>
                  <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText} mb-1`}>{item.title}</h3>
                  <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} leading-relaxed`}>{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <OpenPlatformLegalDownloads />

        <section>
          <div className={`${uiSurfaces.panelStrong} rounded-brand-lg p-6 sm:p-8`}>
            <h2 className={`text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText} libereal-heading-balance mb-3`}>
              申请成为合作供应商
            </h2>
            <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary} leading-relaxed mb-5`}>
              请将公司营业执照、产品目录、品牌授权链路或相关生产经营资质发送至 sales@libereal.cn，采购合作团队将在核实后与您对接。
            </p>
            <a
              href="mailto:sales@libereal.cn"
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-brand px-4 py-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}
            >
              <Mail size={16} />
              <span>发送合作资料至 sales@libereal.cn</span>
            </a>
          </div>
        </section>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}
