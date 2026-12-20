import { KeyValueList } from '@/components/ui/KeyValueList';
import type { Metadata } from 'next';
import { HangingList } from '@/components/ui/HangingList';
import { uiSurfaces } from '@/lib/ui-surfaces';
import SiteFooter from '@/components/SiteFooter';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { LegalDocumentDownloads } from '@/components/legal/LegalConsentChecklist';
import { listLegalDocuments } from '@/lib/legal-documents';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '网站法律声明、公司资质与免责说明',
  description:
    '查看 LIBEREAL（南京天放生物科技有限公司）网站法律声明，包括运营主体信息、商标与知识产权声明、产品技术信息参考边界及平台合规文书说明。',
  path: '/legal',
});

export const dynamic = 'force-dynamic';

export default async function LegalPage() {
  const documents = await listLegalDocuments('legal');
  return (
    <div className={`${uiSurfaces.servicePage} flex min-h-screen flex-col`}>
      <AdaptiveHeader />
      <main id="page-top" tabIndex={-1} className="mx-auto w-full max-w-[736px] flex-1 px-4 pb-16 pt-8 sm:px-8 sm:pt-12">
        <div className="mb-4">
          <Link href="/" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-2`}>
            <ArrowLeft aria-hidden="true" className="size-4" /> 返回首页
          </Link>
        </div>
        <h1 className="text-[var(--brand-color-text)] mb-2 text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">法律声明</h1>
        <p className="mb-8 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">更新日期：2026年12月17日</p>

        <article className={`${uiSurfaces.panel} space-y-8 p-4 [overflow-wrap:anywhere] [&_p]:leading-[1.75] [&_strong]:font-medium sm:space-y-10 sm:p-8`}>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">一、公司信息</h2>
            <KeyValueList className="space-y-2 rounded-[var(--brand-border-radius)] bg-[var(--brand-color-bg-subtle)] p-4 sm:p-5" items={[
              { label: <>公司名称:</>, value: <>南京天放生物科技有限公司</> },
              { label: <>统一社会信用代码:</>, value: <>91320114339293690A</> },
              { label: <>地址:</>, value: <>南京市雨花台区西善桥南路108号</> },
              { label: <>电子邮件:</>, value: <>legal@libereal.cn</> },
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">二、ICP 备案信息</h2>
            <KeyValueList className="space-y-2 rounded-[var(--brand-border-radius)] bg-[var(--brand-color-bg-subtle)] p-4 sm:p-5" items={[
              { label: <>ICP备案号:</>, value: <>苏ICP备2026025232号</> },
              { label: <>公安机关备案号:</>, value: <>苏公网安备32011402012523号</> },
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">三、免责声明</h2>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>本站产品信息来源于供应商及公开资料,并采取合理措施维护准确性和时效性。发现错误后将及时更正,具体交易内容以有效订单、报价确认或书面协议为准。</>,
              <>产品价格、库存和预计货期会随市场及厂家供货情况变化。合同成立前可更新相关信息,合同成立后依订单快照和有效约定履行。</>,
              <>实验方法和产品资料用于科研参考,不能替代专业判断。因依赖一般性资料产生的损失,根据资料性质、双方过错、因果关系和适用法律确定责任。</>,
              <>产品使用前应阅读原厂说明书并遵守储存和操作要求。因使用或储存不当造成的损失,由相应责任方承担;产品质量及法律规定不得免除的责任除外。</>,
              <>本站部分内容可能存在翻译或编辑误差,以原厂英文资料为准。</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">四、知识产权保护</h2>
            <div className="bg-[var(--brand-color-bg-subtle)] rounded-xl p-5 space-y-3 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
              <p><strong>商标声明：</strong>&quot;LIBEREAL&quot;及相关图形、标识均为南京天放生物科技有限公司的注册商标，受中华人民共和国商标法保护。未经本公司书面授权，任何单位和个人不得擅自使用。</p>
              <p><strong>Logo 图形声明：</strong>本网站使用的绿色渐变树叶图形为本公司专有视觉标识，受中华人民共和国著作权法及相关知识产权法律保护。未经本公司书面许可，任何人不得复制、修改、传播或以其他方式使用该图形。</p>
              <p><strong>侵权责任：</strong>任何未经授权擅自使用本公司注册商标或Logo图形的行为，本公司将依法追究其法律责任，包括但不限于停止侵权、消除影响、赔偿损失等。</p>
            </div>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">五、适用法律</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              本网站及本条款受中华人民共和国法律管辖。如发生争议,双方应友好协商解决;协商不成时,提交合同签订地有管辖权的人民法院诉讼解决。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">六、联系我们</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
              如对本法律声明有任何疑问,请联系:<a href="mailto:legal@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>legal@libereal.cn</a>
            </p>
          </section>

          <section>
            <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-4">
              LIBEREAL 为南京天放生物科技有限公司自营科研采购网站，以下商事文书仅作自营供应链采购与 B2B 客户框架合作签署参照。
            </p>
            <LegalDocumentDownloads documents={documents} title="商事文书下载" />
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
