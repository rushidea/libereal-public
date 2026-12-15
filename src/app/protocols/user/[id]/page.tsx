'use client';

import { RelativeTime } from '@/components/ui/RelativeTime';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Package,
  User,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import type { ProtocolContent, UserRecipe } from '@/components/community/types';
import { parseProtocolSteps } from '@/lib/protocol-steps';
import { uiSurfaces } from '@/lib/ui-surfaces';

const DIFFICULTY_DOT_CLASS: Record<ProtocolContent['difficulty'], string> = {
  基础: 'bg-[var(--brand-color-success)]',
  中级: 'bg-[var(--brand-color-warning)]',
  高级: 'bg-[var(--brand-color-error)]',
};

export default function UserProtocolDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const [recipe, setRecipe] = useState<UserRecipe | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/user/recipes/public?id=${encodeURIComponent(id)}&type=protocol`)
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
              方案未找到
            </h1>
            <p className={`mb-5 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              该用户分享的实验方案可能已被作者取消公开或删除。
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

  const content = recipe.content as ProtocolContent;
  const displayName = recipe.wechatNickname || recipe.authorName || '匿名用户';
  const parsed = parseProtocolSteps(content.steps || []);
  const dotClass = DIFFICULTY_DOT_CLASS[content.difficulty] ?? 'bg-[var(--brand-color-neutral)]';
  const tips = (content.tips || []).filter((t) => t.trim());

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
              { label: content.title },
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
                <User className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}>
                  {content.title}
                </h1>
                <div className={`mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                  <span className={`font-medium ${uiSurfaces.textInteractive}`}>用户贡献</span>
                  <span aria-hidden="true">·</span>
                  <span className={`inline-flex items-center gap-1.5 ${uiSurfaces.textSecondary}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
                    <span>{content.difficulty}</span>
                  </span>
                  {content.category ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{content.category}</span>
                    </>
                  ) : null}
                  {content.duration ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{content.duration}</span>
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

          {parsed.totalSteps > 0 ? (
            <section className={`mb-5 rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
              <h2 className={`mb-4 border-b border-[var(--brand-color-hairline)] pb-3 text-[length:var(--type-section-mobile)] font-medium sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
                实验步骤
              </h2>
              <div className="space-y-6">
                {parsed.sections.map((section, sIdx) => (
                  <div key={sIdx}>
                    {section.title ? (
                      <div className="mb-3 flex flex-wrap items-center gap-2.5">
                        <span className="rounded bg-[var(--brand-color-primary-bg)] px-2 py-0.5 text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                          阶段 {sIdx + 1}
                        </span>
                        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                          {section.title}
                        </h3>
                      </div>
                    ) : null}
                    <ol className="space-y-3">
                      {section.items.map((step) => (
                        <li key={step.index} className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-x-3">
                          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] text-[length:var(--type-meta)] font-medium tabular-nums text-[var(--brand-color-text-interactive)]">
                            {step.index}
                          </span>
                          <span className={`pt-0.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.text}`}>
                            {step.text}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {tips.length > 0 ? (
            <section className="mb-5 rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-warning-border)] border-l-[3px] border-l-[var(--brand-color-warning)] bg-[var(--brand-color-warning-bg)] p-5 sm:p-6">
              <h2 className={`mb-3 flex items-center gap-2 text-[length:var(--type-section-mobile)] font-medium sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
                <AlertTriangle className="h-5 w-5 text-[var(--brand-color-warning-text)]" aria-hidden="true" />
                <span>注意事项</span>
              </h2>
              <ul className="space-y-2">
                {tips.map((tip, idx) => (
                  <li
                    key={idx}
                    className={`grid grid-cols-[18px_minmax(0,1fr)] items-start gap-x-2.5 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}
                  >
                    <CheckCircle2 className="mt-1 h-4 w-4 text-[var(--brand-color-success-text)]" aria-hidden="true" />
                    <span>{tip}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {content.relatedProducts && content.relatedProducts.length > 0 ? (
            <section className={`rounded-[var(--brand-border-radius-lg)] p-5 sm:p-6 ${uiSurfaces.panel}`}>
              <h2 className={`mb-4 text-[length:var(--type-section-mobile)] font-medium sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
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
                        {product.cat} · {product.code}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </main>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </>
  );
}
