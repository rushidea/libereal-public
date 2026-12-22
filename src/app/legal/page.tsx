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
    '查看 LIBEREAL（南京天放生物科技有限公司）网站法律声明，包括运营主体信息、备案信息、商业标识与知识产权声明、科研用途与智能客服参考边界及平台合规文书说明。',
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
        <p className="mb-8 text-[length:var(--type-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">更新日期：2026年12月21日</p>

        <article className={`${uiSurfaces.panel} space-y-8 p-4 [overflow-wrap:anywhere] [&_p]:leading-[1.75] [&_strong]:font-medium sm:space-y-10 sm:p-8`}>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">一、公司信息与主体定位</h2>
            <KeyValueList className="space-y-2 rounded-[var(--brand-border-radius)] bg-[var(--brand-color-bg-subtle)] p-4 sm:p-5" items={[
              { label: <>公司名称：</>, value: <>南京天放生物科技有限公司</> },
              { label: <>统一社会信用代码：</>, value: <>91320114339293690A</> },
              { label: <>地址：</>, value: <>南京市雨花台区西善桥南路108号</> },
              { label: <>主体定位：</>, value: <>自营科研试剂、耗材与仪器采购网站（不设第三方商户自助开店或撮合交易市场，不开展医疗临床诊断服务）</> },
              { label: <>法务合规邮箱：</>, value: <>legal@libereal.cn</> },
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">二、ICP 备案与公安联网备案信息</h2>
            <KeyValueList className="space-y-2 rounded-[var(--brand-border-radius)] bg-[var(--brand-color-bg-subtle)] p-4 sm:p-5" items={[
              {
                label: <>ICP 备案号：</>,
                value: (
                  <a href="https://beian.miit.gov.cn" target="_blank" rel="noopener noreferrer" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>
                    苏ICP备2026025232号
                  </a>
                ),
              },
              {
                label: <>公安机关备案号：</>,
                value: (
                  <a href="https://beian.mps.gov.cn/#/query/webSearch?code=32011402012523" target="_blank" rel="noopener noreferrer" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>
                    苏公网安备32011402012523号
                  </a>
                ),
              },
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">三、免责声明与科研用途边界</h2>
            <HangingList className="!text-[length:var(--type-body)] leading-[1.75]" items={[
              <>本站产品信息来源于供应商及公开资料，并采取合理措施维护准确性和时效性。发现错误后将及时更正，具体交易内容以有效订单、报价确认或书面协议为准。</>,
              <>产品价格、库存和预计货期会随市场及厂家供货情况变化。合同成立前可更新相关信息，合同成立后依订单快照和有效约定履行。</>,
              <><strong>仅限科研用途（RUO）：</strong>本站展示与销售的生物试剂、耗材及仪器默认仅限专业机构用于科学研究，不得用于临床诊断、人体治疗、食品或化妆品等非科研合规用途；涉危险化学品、易制毒/易制爆化学品或特殊生物材料的，须符合国家相关资质与储运处置规定。</>,
              <><strong>人工智能客服参考边界：</strong>本站在线智能客服回复由人工智能辅助生成并标注身份，仅作产品目录查询、参数参考与流程指引，不构成正式报价要约、合同承诺或实验/临床指导。</>,
              <>实验方法和产品资料用于科研参考，不能替代专业判断。因依赖一般性资料产生的损失，根据资料性质、双方过错、因果关系和适用法律确定责任。</>,
              <>产品使用前应阅读原厂说明书并遵守储存和操作要求。因使用或储存不当造成的损失，由相应责任方承担；产品质量及法律规定不得免除的责任除外。</>,
              <>本站部分内容可能存在翻译或编辑误差，以原厂英文资料为准。</>,
            ]} />
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">四、知识产权保护</h2>
            <div className="bg-[var(--brand-color-bg-subtle)] rounded-xl p-5 space-y-3 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
              <p><strong>商业标识与商标声明：</strong>“LIBEREAL”及相关文字、图形标识为南京天放生物科技有限公司正在申请注册或依法享有在先权益的商业标识，受《中华人民共和国商标法》《中华人民共和国反不正当竞争法》及相关知识产权法律保护。未经本公司书面授权，任何单位和个人不得擅自使用或作引人误解的商业宣传。</p>
              <p><strong>视觉标识著作权声明：</strong>本网站使用的 LIBEREAL 专有绿色几何矢量图形及品牌字标受《中华人民共和国著作权法》及相关知识产权法律保护。未经本公司书面许可，任何人不得复制、修改、传播或以其他方式商用。</p>
              <p><strong>第三方品牌权利与侵权通知：</strong>本站展示的各品牌原厂商标、商品图片、验证图谱与技术说明书等知识产权归各原厂或品牌权利人所有，本站仅作合法经销展示。如权利人认为站内内容涉嫌侵犯合法权益，请发送权属证明与具体链接至 <a href="mailto:legal@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>legal@libereal.cn</a>，我们将在核实后依法及时处理。</p>
              <p><strong>侵权责任：</strong>任何未经授权擅自使用本公司商业标识、专有图形或盗用本站原创内容的行为，本公司将依法追究其法律责任，包括但不限于停止侵权、消除影响、赔偿损失等。</p>
            </div>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">五、适用法律与争议管辖</h2>
            <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] leading-relaxed">
              本网站及本声明受中华人民共和国法律管辖。本合同签订地为南京市雨花台区（本公司住所地）。如发生争议，双方应友好协商解决；协商不成时，提交南京市雨花台区有管辖权的人民法院诉讼解决（生活消费用途订单法律另有强制管辖规定的，从其规定）。
            </p>
          </section>

          <section>
            <h2 className="text-[var(--brand-color-text)] mb-3 text-[length:var(--type-section-mobile)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance sm:text-[length:var(--type-section)]">六、联系我们</h2>
            <KeyValueList className="space-y-2 rounded-[var(--brand-border-radius)] bg-[var(--brand-color-bg-subtle)] p-4 sm:p-5" items={[
              { label: <>法务合规与隐私投诉：</>, value: <a href="mailto:legal@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>legal@libereal.cn</a> },
              { label: <>商务采购与供应商对接：</>, value: <a href="mailto:sales@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>sales@libereal.cn</a> },
              { label: <>售后与技术支持：</>, value: <a href="mailto:support@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>support@libereal.cn</a> },
              { label: <>综合事务：</>, value: <a href="mailto:info@libereal.cn" className={`${uiSurfaces.textInteractive} ${uiSurfaces.focusRing} rounded-sm underline underline-offset-2`}>info@libereal.cn</a> },
            ]} />
          </section>

          <section>
            <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-4">
              LIBEREAL 为南京天放生物科技有限公司自营科研采购网站，以下站内政策与商事文书供客户、供应商及合作伙伴查阅参照。
            </p>
            <LegalDocumentDownloads documents={documents} title="站内政策与商事文书" />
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
