'use client';

import { RelativeTime } from '@/components/ui/RelativeTime';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Beaker,
  Package,
  Thermometer,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import type { RecipeContent, UserRecipe } from '@/components/community/types';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function UserBufferDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const [recipe, setRecipe] = useState<UserRecipe | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/user/recipes/public?id=${encodeURIComponent(id)}&type=buffer`)
      .then((r) => r.json())
      .then((data) => {
        if (data.recipe) setRecipe(data.recipe);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <>
        <AdaptiveHeader showNav={true} />
        <div className={`min-h-[70vh] px-4 py-12 ${uiSurfaces.servicePage}`}>
          <div className={`mx-auto max-w-4xl space-y-4 rounded-[var(--brand-border-radius-lg)] p-6 ${uiSurfaces.panel}`}>
            <div className={`${uiSurfaces.skeleton} h-7 w-2/3`} />
            <div className={`${uiSurfaces.skeleton} h-4 w-1/3`} />
            <div className={`${uiSurfaces.skeleton} h-20 w-full`} />
          </div>
        </div>
        <MobileBottomNav />
        <SiteFooter />
      </>
    );
  }

  if (!recipe) {
    return (
      <>
        <AdaptiveHeader showNav={true} />
        <div className={`flex min-h-[70vh] items-center justify-center px-4 ${uiSurfaces.servicePage}`}>
          <div className={`w-full max-w-md rounded-[var(--brand-border-radius-lg)] p-8 text-center ${uiSurfaces.panel}`}>
            <h1 className={`mb-2 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>
              配方未找到
            </h1>
            <p className={`mb-5 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              该用户分享的缓冲液配方可能已被作者取消公开或删除。
            </p>
            <Link href="/protocols?tab=community" className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]! ${uiSurfaces.focusRing}`}>
              返回用户贡献
            </Link>
          </div>
        </div>
        <MobileBottomNav />
        <SiteFooter />
      </>
    );
  }

  const content = recipe.content as RecipeContent;
  const displayName = recipe.wechatNickname || recipe.authorName || '匿名用户';
  const components = (content.components || []).filter((c) => c.name.trim());
  const preparation = (content.preparation || []).filter((p) => p.trim());

  return (
    <>
      <AdaptiveHeader showNav={true} />

      <div className={`min-h-screen overflow-x-clip pb-20 lg:pb-8 ${uiSurfaces.servicePage}`}>
        <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          <Breadcrumb
            items={[
              { label: '首页', href: '/' },
              { label: '实验方案库', href: '/protocols' },
              { label: '用户贡献', href: '/protocols?tab=community' },
              { label: content.name },
            ]}
          />

          <div className="mb-4">
            <Link
              href="/protocols?tab=community"
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--brand-border-radius)] px-3.5 text-[length:var(--type-button)] font-medium ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>返回用户贡献</span>
            </Link>
          </div>

          <section className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
            <div className="flex items-start gap-4">
              <div className="libereal-icon-tile mt-0.5 h-12 w-12 shrink-0">
                <Beaker className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>
                  {content.name}
                </h1>
                <div className={`mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  <span className={`font-medium ${uiSurfaces.textInteractive}`}>用户贡献</span>
                  {content.category ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className={uiSurfaces.textSecondary}>{content.category}</span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            {content.description ? (
              <p className={`mt-4 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
                {content.description}
              </p>
            ) : null}

            <div className="mt-5 flex items-center gap-3 border-t border-[var(--brand-color-hairline)] pt-4">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--brand-color-primary-bg)] text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
                {recipe.displayAvatarUrl ? (
                  <Image
                    src={recipe.displayAvatarUrl}
                    alt={displayName}
                    width={32}
                    height={32}
                    className="h-full w-full object-cover"
                    suppressHydrationWarning
                  />
                ) : (
                  displayName.charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
                  贡献者：<span className={`font-medium ${uiSurfaces.titleText}`}>{displayName}</span>
                </p>
                <p className={`text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                  分享于 <RelativeTime value={recipe.updatedAt} locale="zh-CN" timeZone="Asia/Shanghai" />
                </p>
              </div>
            </div>
          </section>

          {components.length > 0 ? (
            <section className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
              <h2 className={`mb-4 border-b border-[var(--brand-color-hairline)] pb-3 text-[length:var(--type-section-mobile)] font-medium sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
                配方成分
              </h2>
              <div role="region" aria-label="配方成分表" tabIndex={0} className={`max-w-full overflow-x-auto rounded-sm ring-inset ${uiSurfaces.focusRing}`}>
                <table className="w-full table-fixed border-collapse [overflow-wrap:anywhere]">
                  <thead>
                    <tr className="border-b border-[var(--brand-color-hairline)]">
                      <th scope="col" className={`py-2.5 pr-3 text-left text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                        成分名称
                      </th>
                      <th scope="col" className={`py-2.5 text-right text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                        用量
                      </th>
                      <th scope="col" className={`py-2.5 pl-4 text-left text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                        备注
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {components.map((comp, idx) => (
                      <tr key={idx} className="border-b border-[var(--brand-color-hairline)] last:border-b-0">
                        <td className={`py-3 pr-3 text-[length:var(--type-body)] ${uiSurfaces.text}`}>
                          {comp.name}
                        </td>
                        <td className={`py-3 text-right font-mono text-[length:var(--type-body)] font-medium tabular-nums ${uiSurfaces.textSecondary}`}>
                          {comp.amount}
                        </td>
                        <td className={`py-3 pl-4 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                          {comp.notes || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {preparation.length > 0 ? (
            <section className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
              <h2 className={`mb-4 border-b border-[var(--brand-color-hairline)] pb-3 text-[length:var(--type-section-mobile)] font-medium sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
                配制步骤
              </h2>
              <ol className="space-y-3">
                {preparation.map((step, idx) => (
                  <li key={idx} className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-x-3">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                      {idx + 1}
                    </span>
                    <span className={`pt-0.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.text}`}>
                      {step}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <div className="space-y-5">
            {content.storage ? (
              <section className={`rounded-[var(--brand-border-radius-lg)] bg-[var(--brand-color-bg-subtle)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
                <h2 className={`mb-2 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                  <Thermometer className="h-4 w-4 text-[var(--brand-color-text-interactive)]" aria-hidden="true" />
                  <span>保存条件</span>
                </h2>
                <p className={`text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
                  {content.storage}
                </p>
              </section>
            ) : null}

            {content.notes ? (
              <section className="rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-warning-border)] border-l-[3px] border-l-[var(--brand-color-warning)] bg-[var(--brand-color-warning-bg)] p-5 sm:p-6">
                <h2 className={`mb-2 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                  <AlertTriangle className="h-4 w-4 text-[var(--brand-color-warning-text)]" aria-hidden="true" />
                  <span>注意事项与备注</span>
                </h2>
                <p className={`whitespace-pre-wrap text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
                  {content.notes}
                </p>
              </section>
            ) : null}

            {content.relatedProducts && content.relatedProducts.length > 0 ? (
              <section className={`rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
                <h2 className={`mb-4 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                  相关产品
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  {content.relatedProducts.map((product, idx) => (
                    <Link
                      key={idx}
                      href={`/products?search=${encodeURIComponent(product.code)}`}
                      className={`flex min-h-[44px] items-center gap-3 rounded-[var(--brand-border-radius)] p-3 transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.panel} ${uiSurfaces.focusRing}`}
                    >
                      <div className="libereal-icon-tile h-10 w-10 shrink-0">
                        <Package className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                          {product.name}
                        </p>
                        <p className={`truncate text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                          {product.cat || product.code}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
