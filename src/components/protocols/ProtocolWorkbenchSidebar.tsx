'use client';

import Link from 'next/link';
import { ArrowRight, BookOpen, Compass, FlaskConical, Package } from 'lucide-react';
import type { CrossLinkedScene } from '@/data/knowledge-cross-links';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type LinkedBufferItem = {
  id: string;
  name: string;
  category: string;
};

export type LinkedTrendItem = {
  id: string;
  label: string;
  href: string;
  sectionLabel?: string;
};

export type LinkedProductItem = {
  name: string;
  cat: string;
  code: string;
};

export interface ProtocolWorkbenchSidebarProps {
  relatedBuffers: readonly LinkedBufferItem[];
  relatedTrends: readonly LinkedTrendItem[];
  relatedProducts?: readonly LinkedProductItem[];
  relatedScenes?: readonly CrossLinkedScene[];
  category: string;
}

export default function ProtocolWorkbenchSidebar({
  relatedBuffers,
  relatedTrends,
  relatedProducts,
  relatedScenes,
  category,
}: ProtocolWorkbenchSidebarProps) {
  return (
    <aside aria-label="实验配套资源" className="min-w-0 space-y-4 lg:sticky lg:top-24">
      {relatedScenes && relatedScenes.length > 0 ? (
        <section className={`${uiSurfaces.panel} min-w-0 p-5`}>
          <h2
            className={`mb-3 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
          >
            <Compass
              className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
              aria-hidden="true"
            />
            <span>所属实验场景工作台</span>
          </h2>
          <ul className="divide-y divide-[var(--brand-color-hairline)]">
            {relatedScenes.map((scene) => (
              <li key={scene.slug}>
                <Link
                  href={`/scenes/${scene.slug}`}
                  className={`group flex min-h-[44px] items-center justify-between gap-3 py-2.5 text-[length:var(--type-card-body)] transition-colors hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
                >
                  <span className="min-w-0">
                    <span className={`block truncate font-medium ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive)]`}>
                      {scene.title}
                    </span>
                    <span className={`mt-0.5 block truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                      {scene.eyebrow}
                    </span>
                  </span>
                  <ArrowRight
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none ${uiSurfaces.textInteractive}`}
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {relatedBuffers.length > 0 ? (
        <section className={`${uiSurfaces.panel} min-w-0 p-5`}>
          <h2
            className={`mb-3 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
          >
            <FlaskConical
              className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
              aria-hidden="true"
            />
            <span>配套缓冲液配方</span>
          </h2>
          <ul className="divide-y divide-[var(--brand-color-hairline)]">
            {relatedBuffers.map((buf) => (
              <li key={buf.id}>
                <Link
                  href={`/protocols/buffers/${buf.id}`}
                  className={`group flex min-h-[44px] items-center justify-between gap-3 py-2.5 text-[length:var(--type-card-body)] transition-colors hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
                >
                  <span className="min-w-0">
                    <span className={`block truncate font-medium ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive)]`}>
                      {buf.name}
                    </span>
                    <span className={`mt-0.5 block truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                      {buf.category}
                    </span>
                  </span>
                  <ArrowRight
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none ${uiSurfaces.textInteractive}`}
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-2 border-t border-[var(--brand-color-hairline)] pt-2">
            <Link
              href="/protocols?tab=calculators"
              className={`inline-flex min-h-[44px] items-center gap-1.5 text-[length:var(--type-card-button)] font-medium hover:underline hover:underline-offset-4 sm:min-h-[34px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
            >
              <span>前往摩尔浓度与稀释计算工具</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </section>
      ) : null}

      {relatedTrends.length > 0 ? (
        <section className={`${uiSurfaces.panel} min-w-0 p-5`}>
          <h2
            className={`mb-3 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
          >
            <BookOpen
              className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
              aria-hidden="true"
            />
            <span>关联前沿研究专题</span>
          </h2>
          <ul className="divide-y divide-[var(--brand-color-hairline)]">
            {relatedTrends.map((trend) => (
              <li key={trend.id}>
                <Link
                  href={trend.href}
                  className={`group flex min-h-[44px] items-center justify-between gap-3 py-2.5 text-[length:var(--type-card-body)] transition-colors ${uiSurfaces.focusRing}`}
                >
                  <span className="min-w-0">
                    <span className={`block font-medium leading-[1.4] ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive)]`}>
                      {trend.label}
                    </span>
                    {trend.sectionLabel ? (
                      <span className={`mt-0.5 block truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                        {trend.sectionLabel}
                      </span>
                    ) : null}
                  </span>
                  <ArrowRight
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none ${uiSurfaces.textInteractive}`}
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={`${uiSurfaces.panel} min-w-0 p-5`}>
        <h2
          className={`mb-3 flex items-center gap-2 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
        >
          <Package
            className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
            aria-hidden="true"
          />
          <span>相关实验试剂与耗材</span>
        </h2>

        {relatedProducts && relatedProducts.length > 0 ? (
          <ul className="mb-4 divide-y divide-[var(--brand-color-hairline)]">
            {relatedProducts.map((prod, idx) => (
              <li key={`${prod.code || prod.name}-${idx}`}>
                <Link
                  href={`/products/catalog?q=${encodeURIComponent(prod.name)}`}
                  className={`group flex min-h-[44px] items-center justify-between gap-3 py-2.5 transition-colors ${uiSurfaces.focusRing}`}
                >
                  <span className="min-w-0">
                    <span className={`block truncate text-[length:var(--type-card-body)] font-medium ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive)]`}>
                      {prod.name}
                    </span>
                    <span className={`mt-0.5 flex flex-wrap items-center gap-x-2 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                      <span>{prod.cat}</span>
                      {prod.code ? (
                        <span className="font-mono tabular-nums">{prod.code}</span>
                      ) : null}
                    </span>
                  </span>
                  <ArrowRight
                    className={`h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none ${uiSurfaces.textInteractive}`}
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}

        <Link
          href={`/products/catalog?q=${encodeURIComponent(category)}`}
          className={`${uiSurfaces.buttonPrimary} min-h-[44px] w-full justify-center text-[length:var(--type-card-button)] active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100`}
        >
          <span>按「{category}」检索配套试剂</span>
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </Link>
      </section>
    </aside>
  );
}
