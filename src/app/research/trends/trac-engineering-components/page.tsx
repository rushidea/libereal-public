import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { tracEngineeringKnowledge } from '@/data/knowledge/trac-engineering';
import { isKnowledgeStagingEnabled, productMatchesKnowledgeCard } from '@/lib/knowledge-staging';
import { getProductDetailHref } from '@/lib/product-href';
import { prisma } from '@/lib/prisma';
import ResearchDeepDiveToc from '@/components/research/ResearchDeepDiveToc';
import { HangingList } from '@/components/ui/HangingList';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const dynamic = 'force-dynamic';

const tocItems = [
  { id: 'scope', number: '01', label: '适用语境' },
  { id: 'components', number: '02', label: '组分候选' },
  { id: 'coverage', number: '03', label: '证据与缺口' },
  { id: 'seo-review', number: '04', label: '内容审查' },
  { id: 'faq-review', number: '05', label: '问答审查' },
];

export const metadata: Metadata = {
  title: 'TRAC 工程位点研究证据（内部预览）',
  description: 'TRAC 工程语境、证据边界与受限科研组件候选的内部 staging 预览。',
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
  other: { bingbot: 'noindex, nofollow, noarchive' },
};

export default async function TracEngineeringComponentsPage() {
  if (!isKnowledgeStagingEnabled()) notFound();

  const identities = await prisma.product.findMany({
    where: { id: { in: tracEngineeringKnowledge.products.map((product) => product.productId) } },
    select: { id: true, brand: true, catalogNumber: true, name: true, hazardous: true },
  });
  const identityById = new Map(identities.map((product) => [product.id, product]));
  const visibleProducts = tracEngineeringKnowledge.products.filter((card) => {
    const matches = productMatchesKnowledgeCard(card, identityById.get(card.productId));
    if (!matches) {
      console.error('[knowledge-staging] rejected product identity', {
        mappingId: card.mappingId,
        productId: card.productId,
      });
    }
    return matches;
  });

  return (
    <div className={`${uiSurfaces.servicePage} min-h-screen text-[length:var(--type-body)] ${uiSurfaces.text}`}>
      <div className="border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-layout)]">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
          <span className="font-normal text-[length:var(--type-card-title)] tracking-[-0.02em] text-[var(--brand-color-text)]">LIBEREAL</span>
          <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--brand-color-text-secondary)]">
            Internal knowledge preview
          </span>
        </div>
      </div>
      <main className="mx-auto w-full max-w-6xl px-4 py-8 [overflow-wrap:anywhere] sm:px-6 sm:py-12">
        <header id="page-top" tabIndex={-1} className="max-w-[68ch] border-b border-[var(--brand-color-border)] pb-12">
          <p className="mb-5 font-mono text-[length:var(--type-meta)] uppercase tracking-[0.14em] text-[var(--brand-color-text-secondary)]">
            {tracEngineeringKnowledge.eyebrow} · {tracEngineeringKnowledge.releaseId} / {tracEngineeringKnowledge.consensusId}
          </p>
          <h1 className="max-w-[68ch] text-[var(--brand-color-text)] text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance">
            {tracEngineeringKnowledge.title}
          </h1>
          <p className="mt-7 max-w-[68ch] text-[length:var(--type-body)] leading-[1.75] text-[var(--brand-color-text-secondary)] sm:text-[length:var(--type-card-title)]">
            {tracEngineeringKnowledge.scope}
          </p>
          <div className="mt-7 inline-flex rounded-full bg-[var(--brand-color-success-bg)] px-3 py-1.5 text-[length:var(--type-meta)] font-medium tracking-wide text-[var(--brand-color-success-text)]">
            {tracEngineeringKnowledge.evidenceBadge}
          </div>
        </header>

        <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-8">
          <ResearchDeepDiveToc items={tocItems} hasSiteHeader={false} />
          <div className="min-w-0">
            <section id="scope" tabIndex={-1} className="scroll-mt-[52px] lg:scroll-mt-0 grid gap-5 py-12 md:grid-cols-[1.15fr_0.85fr]" aria-labelledby="scope-heading">
              <article className="rounded-brand-lg border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-4 sm:p-6">
                <h2 id="scope-heading" className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-text)]">适用语境</h2>
                <p className="mt-4 leading-[1.65] text-[var(--brand-color-text-secondary)]">{tracEngineeringKnowledge.context}</p>
              </article>
              <article className="rounded-brand-lg border border-[var(--brand-color-border)] bg-[var(--brand-color-warning-bg)] p-4 sm:p-6">
                <h2 className={`${uiSurfaces.text} text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance`}>禁止外推</h2>
                <ul className={`mt-4 space-y-2 text-[length:var(--type-body)] leading-6 ${uiSurfaces.text}`}>
                  {tracEngineeringKnowledge.requiredLimitations.map((limitation) => (
                    <li key={limitation} className="border-b border-[var(--brand-color-warning-border)] pb-2 last:border-0 last:pb-0">
                      {limitation}
                    </li>
                  ))}
                </ul>
              </article>
            </section>

            <section id="components" tabIndex={-1} className="scroll-mt-[52px] lg:scroll-mt-0 py-8 sm:py-10" aria-labelledby="components-heading">
              <div className="max-w-[68ch]">
                <p className="font-mono text-[length:var(--type-meta)] uppercase tracking-[0.12em] text-[var(--brand-color-text-secondary)]">Component candidates</p>
                <h2 id="components-heading" className="mt-3 font-medium libereal-heading-balance text-[length:var(--type-section-mobile)] tracking-[-0.025em] text-[var(--brand-color-text)] sm:text-[length:var(--type-section)]">
                  科研工作流组件
                </h2>
                <p className="mt-4 leading-[1.65] text-[var(--brand-color-text-secondary)]">
                  这里展示的是证据受限的组件候选，不是推荐组合，也不是完整 TRAC 实验方案。
                </p>
              </div>

              <div className="mt-8 grid gap-5 md:grid-cols-2">
                {visibleProducts.map((product) => (
                  <article key={product.mappingId} className="flex flex-col rounded-brand-lg border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-4 sm:p-6">
                    <div className="flex flex-wrap gap-2">
                      {product.riskLabels.map((label) => (
                        <span key={label} className="rounded-full bg-[var(--brand-color-error-bg)] px-2.5 py-1 text-[11px] font-medium tracking-wide text-[var(--brand-color-error-text)] dark:text-red-200">
                          {label}
                        </span>
                      ))}
                    </div>
                    <h3 className="mt-6 text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">{product.displayLabel}</h3>
                    <p className="mt-2 font-mono text-[length:var(--type-meta)] leading-5 text-[var(--brand-color-text-secondary)]">
                      {product.brand} · {product.catalogNumber} · {product.mappingId}
                    </p>
                    <p className="mt-5 text-[length:var(--type-body)] font-medium text-[var(--brand-color-success-text)]">{product.evidenceBadge}</p>
                    <p className="mt-5 flex-1 border-l-2 border-[var(--brand-color-error-border)] pl-4 text-[length:var(--type-body)] leading-[1.65] text-[var(--brand-color-text-secondary)]">
                      {product.mandatoryDisclaimer}
                    </p>
                    <Link
                      href={getProductDetailHref(product.catalogNumber, product.brand)}
                      className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing} mt-7 inline-flex min-h-[44px] w-fit items-center px-4`}
                    >
                      查看商品详情
                    </Link>
                  </article>
                ))}
              </div>

              {visibleProducts.length !== tracEngineeringKnowledge.products.length ? (
                <p className={`mt-5 rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3 text-[length:var(--type-body)] ${uiSurfaces.text}`}>
                  部分组件因商品身份复核未通过而隐藏。请查看内部 staging 日志。
                </p>
              ) : null}
            </section>

            <section id="coverage" tabIndex={-1} className="scroll-mt-[52px] lg:scroll-mt-0 py-10 sm:py-12" aria-labelledby="coverage-heading">
              <p className="font-mono text-[length:var(--type-meta)] uppercase tracking-[0.12em] text-[var(--brand-color-text-secondary)]">Coverage and gaps</p>
              <h2 id="coverage-heading" className="mt-3 font-medium libereal-heading-balance text-[length:var(--type-section-mobile)] tracking-[-0.025em] text-[var(--brand-color-text)] sm:text-[length:var(--type-section)]">
                需求覆盖与证据空缺
              </h2>
              <div className="mt-8 divide-y divide-[var(--brand-color-border)] border-y border-[var(--brand-color-border)]">
                {tracEngineeringKnowledge.coverage.map((item) => (
                  <article key={item.requirementId} className="grid gap-3 py-6 md:grid-cols-[8rem_1fr]">
                    <div>
                      <p className="font-mono text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{item.requirementId}</p>
                      <p className={`mt-2 text-[length:var(--type-meta)] font-medium ${item.status === 'component_only' ? uiSurfaces.text : 'text-[var(--brand-color-error-text)] dark:text-red-200'}`}>
                        {item.status === 'component_only' ? '部分覆盖' : '暂无候选'}
                      </p>
                    </div>
                    <div>
                      <h3 className="text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">{item.label}</h3>
                      <p className="mt-2 text-[length:var(--type-body)] leading-[1.65] text-[var(--brand-color-text-secondary)]">{item.explanation}</p>
                      <p className="mt-2 text-[length:var(--type-body)] leading-[1.65] text-[var(--brand-color-text-secondary)]">缺失证据：{item.missingEvidence}</p>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section id="seo-review" tabIndex={-1} className="scroll-mt-[52px] lg:scroll-mt-0 border-t border-[var(--brand-color-border)] py-10 sm:py-12" aria-labelledby="seo-review-heading">
              <div className="max-w-[68ch]">
                <p className="font-mono text-[length:var(--type-meta)] uppercase tracking-[0.12em] text-[var(--brand-color-text-secondary)]">Internal content model</p>
                <h2 id="seo-review-heading" className="mt-3 font-medium libereal-heading-balance text-[length:var(--type-section-mobile)] tracking-[-0.025em] text-[var(--brand-color-text)] sm:text-[length:var(--type-section)]">
                  SEO 结构审阅
                </h2>
                <p className="mt-4 leading-[1.65] text-[var(--brand-color-text-secondary)]">
                  以下内容仅用于检查搜索意图、章节结构与证据血缘，不会写入页面关键词，也不会进入公开索引。
                </p>
              </div>

              <div className="mt-8 grid gap-5 md:grid-cols-2">
                {tracEngineeringKnowledge.seoAssets.map((asset) => (
                  <article key={asset.assetId} className="rounded-brand-lg border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] p-4 sm:p-6">
                    <div className="flex flex-wrap gap-2">
                      <span className="rounded-full bg-[var(--brand-color-error-bg)] px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--brand-color-error-text)] dark:text-red-200">
                        noindex
                      </span>
                      <span className={`rounded-full bg-[var(--brand-color-warning-bg)] px-2.5 py-1 text-[11px] font-medium tracking-wide ${uiSurfaces.text}`}>
                        仅内部 staging
                      </span>
                      <span className="rounded-full bg-[var(--brand-color-success-bg)] px-2.5 py-1 text-[11px] font-medium tracking-wide text-[var(--brand-color-success-text)]">
                        Sol 已终审
                      </span>
                    </div>
                    <p className="mt-6 font-mono text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{asset.assetId} · {asset.contentType}</p>
                    <h3 className="mt-2 text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">{asset.primaryKeyword}</h3>
                    <p className="mt-2 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">搜索意图：{asset.intent}</p>

                    <div className="mt-6 border-t border-[var(--brand-color-border)] pt-5">
                      <h4 className="text-[var(--brand-color-text)] text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">必备章节</h4>
                      <ol className="mt-3 space-y-2 text-[length:var(--type-body)] leading-6 text-[var(--brand-color-text-secondary)]">
                        {asset.requiredSections.map((section, index) => (
                          <li key={section} className="grid grid-cols-[1.5rem_1fr] gap-2">
                            <span className="font-mono text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{String(index + 1).padStart(2, '0')}</span>
                            <span>{section}</span>
                          </li>
                        ))}
                      </ol>
                    </div>

                    <div className="mt-6 grid gap-4 sm:grid-cols-2">
                      <div className="rounded-lg bg-[var(--brand-color-success-bg)] p-4">
                        <h4 className="text-[var(--brand-color-success-text)] text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">允许表达</h4>
                        <HangingList items={asset.allowedClaims} className="mt-3 leading-[1.65]" />
                      </div>
                      <div className="rounded-lg bg-[var(--brand-color-error-bg)] p-4">
                        <h4 className="text-[var(--brand-color-error-text)] dark:text-red-200 text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">禁止表达</h4>
                        <HangingList items={asset.disallowedClaims} className="mt-3 leading-[1.65]" />
                      </div>
                    </div>

                    <div className="mt-6 border-t border-[var(--brand-color-border)] pt-5 font-mono text-[11px] leading-5 text-[var(--brand-color-text-secondary)]">
                      <p>研究证据：{asset.evidenceIds.join(' · ')}</p>
                      <p>产品证据：{asset.productEvidenceIds.join(' · ') || '无'}</p>
                      <p>产品映射：{asset.productMappingIds.join(' · ') || '无'}</p>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section id="faq-review" tabIndex={-1} className="scroll-mt-[52px] lg:scroll-mt-0 border-t border-[var(--brand-color-border)] py-10 sm:py-12" aria-labelledby="faq-review-heading">
              <div className="max-w-[68ch]">
                <p className="font-mono text-[length:var(--type-meta)] uppercase tracking-[0.12em] text-[var(--brand-color-text-secondary)]">Answer boundary review</p>
                <h2 id="faq-review-heading" className="mt-3 font-medium libereal-heading-balance text-[length:var(--type-section-mobile)] tracking-[-0.025em] text-[var(--brand-color-text)] sm:text-[length:var(--type-section)]">
                  客服意图预览
                </h2>
                <p className="mt-4 leading-[1.65] text-[var(--brand-color-text-secondary)]">
                  这是回答边界的只读检查，不是在线客服。所有意图均禁止自动推荐产品，并在超出证据范围时转人工支持。
                </p>
              </div>

              <div className="mt-8 divide-y divide-[var(--brand-color-border)] border-y border-[var(--brand-color-border)]">
                {tracEngineeringKnowledge.faqIntents.map((faq) => (
                  <article key={faq.intentId} className="py-8">
                    <div className="grid gap-4 sm:p-6 lg:grid-cols-[0.8fr_1.2fr]">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{faq.intentId}</span>
                          <span className="rounded-full bg-[var(--brand-color-error-bg)] px-2.5 py-1 text-[11px] font-medium tracking-wide text-[var(--brand-color-error-text)] dark:text-red-200">
                            仅查看、不推荐
                          </span>
                          <span className="rounded-full bg-[var(--brand-color-success-bg)] px-2.5 py-1 text-[11px] font-medium tracking-wide text-[var(--brand-color-success-text)]">
                            Sol 已终审
                          </span>
                        </div>
                        <h3 className="mt-4 text-[var(--brand-color-text)] text-[length:var(--type-card-title)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">{faq.intentName}</h3>
                        <div className="mt-5">
                          <h4 className="text-[var(--brand-color-text-secondary)] text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">示例问题</h4>
                          <ul className="mt-2 space-y-2 text-[length:var(--type-body)] leading-6 text-[var(--brand-color-text-secondary)]">
                            {faq.exampleQuestions.map((question) => <li key={question}>“{question}”</li>)}
                          </ul>
                        </div>
                        <div className="mt-5 font-mono text-[11px] leading-5 text-[var(--brand-color-text-secondary)]">
                          <p>研究证据：{faq.evidenceIds.join(' · ')}</p>
                          <p>产品证据：{faq.productEvidenceIds.join(' · ') || '无'}</p>
                          <p>产品映射：{faq.productMappingIds.join(' · ') || '无'}</p>
                        </div>
                      </div>

                      <div className="space-y-6">
                        <div className="grid gap-5 sm:grid-cols-2">
                          <div>
                            <h4 className="text-[var(--brand-color-text)] text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">回答前澄清</h4>
                            <HangingList items={faq.clarifyingQuestions} className="mt-3 leading-[1.65]" />
                          </div>
                          <div>
                            <h4 className="text-[var(--brand-color-text)] text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">回答提纲</h4>
                            <ol className="mt-3 space-y-2 text-[length:var(--type-body)] leading-6 text-[var(--brand-color-text-secondary)]">
                              {faq.answerOutline.map((item, index) => (
                                <li key={item}>{index + 1}. {item}</li>
                              ))}
                            </ol>
                          </div>
                        </div>
                        <div className="rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-5">
                          <h4 className={`${uiSurfaces.text} text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance`}>强制免责声明</h4>
                          <p className={`mt-2 text-[length:var(--type-body)] leading-[1.65] ${uiSurfaces.text}`}>{faq.mandatoryDisclaimer}</p>
                        </div>
                        <div className="border-l-2 border-[var(--brand-color-error-border)] pl-4">
                          <h4 className="text-[var(--brand-color-error-text)] dark:text-red-200 text-[length:var(--type-card-title-compact)] leading-[var(--type-leading-card-title)] font-medium libereal-heading-balance">人工升级规则</h4>
                          <p className="mt-2 text-[length:var(--type-body)] leading-6 text-[var(--brand-color-text-secondary)]">{faq.escalationRule}</p>
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
            <a href="#page-top" className={`${uiSurfaces.linkButton} ${uiSurfaces.focusRing} mt-8 inline-flex min-h-[44px] items-center`}>
              返回页首
            </a>
          </div>
        </div>
      </main>
      <footer className="border-t border-[var(--brand-color-border)] px-4 py-8 text-center text-[length:var(--type-meta)] leading-5 text-[var(--brand-color-text-secondary)] sm:px-6">
        内部 staging 证据预览 · 不构成产品推荐、完整实验方案或临床主张
      </footer>
    </div>
  );
}
