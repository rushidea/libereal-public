'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Copy, ExternalLink, ShoppingBag, Star } from 'lucide-react';
import type { SceneBundle, SceneIntent, SceneLevel } from '@/data/scenes';
import { sceneIntentLabels, sceneLevelLabels } from '@/data/scenes';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { sceneSurfaceClasses, type SceneTheme } from '@/lib/scene-theme';

const LEVELS: SceneLevel[] = ['beginner', 'intermediate', 'expert'];
const INTENTS: SceneIntent[] = ['first', 'repeat'];

type Props = {
  bundles: Record<SceneLevel, Record<SceneIntent, SceneBundle>>;
  theme: SceneTheme;
  sceneTitle: string;
};

export default function SceneBundleSelector({ bundles, sceneTitle }: Props) {
  const [level, setLevel] = useState<SceneLevel>('beginner');
  const [intent, setIntent] = useState<SceneIntent>('first');
  const [copied, setCopied] = useState(false);

  const bundle = bundles[level][intent];

  function buildCopyText(): string {
    const lines = [
      `${sceneTitle} · ${bundle.title}`,
      bundle.summary,
      '',
      '【必买】',
      ...bundle.required.map((item) => `· ${item}`),
      '',
      '【推荐配置】',
      ...bundle.recommended.map((item) => `· ${item}`),
    ];
    if (bundle.upgrades.length > 0) {
      lines.push('', '【可选升级】', ...bundle.upgrades.map((item) => `· ${item}`));
    }
    lines.push('', '说明：具体货号与品牌请至产品中心选型。');
    return lines.join('\n');
  }

  async function handleCopy() {
    const text = buildCopyText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <section className={`mb-8 p-4 sm:p-5 ${sceneSurfaceClasses.section}`}>
      <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-1 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
            <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden />
            分级选购建议
          </div>
          <h2
            className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
          >
            我该买什么？
          </h2>
          <p className={`mt-1 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
            选择您的经验阶段与采购目的，查看对应的必买清单与产品建议。
          </p>
        </div>
      </div>

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className={`flex gap-1 rounded-brand border p-1 ${sceneSurfaceClasses.subPanel}`}>
          {LEVELS.map((lv) => (
            <button
              key={lv}
              type="button"
              onClick={() => setLevel(lv)}
              className={`min-h-[44px] flex-1 rounded-brand border px-3 py-2 text-[length:var(--type-button)] font-medium transition sm:min-h-[36px] ${sceneSurfaceClasses.focusRing} ${
                level === lv
                  ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-active)] text-[var(--brand-color-text)]'
                  : `border-transparent ${sceneSurfaceClasses.mutedText} hover:text-[var(--brand-color-text)]`
              }`}
            >
              {sceneLevelLabels[lv]}
            </button>
          ))}
        </div>
        <div className={`flex gap-1 rounded-brand border p-1 ${sceneSurfaceClasses.subPanel}`}>
          {INTENTS.map((it) => (
            <button
              key={it}
              type="button"
              onClick={() => setIntent(it)}
              className={`min-h-[44px] flex-1 rounded-brand border px-4 py-2 text-[length:var(--type-button)] font-medium transition sm:min-h-[36px] ${sceneSurfaceClasses.focusRing} ${
                intent === it
                  ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-active)] text-[var(--brand-color-text)]'
                  : `border-transparent ${sceneSurfaceClasses.mutedText} hover:text-[var(--brand-color-text)]`
              }`}
            >
              {sceneIntentLabels[it]}
            </button>
          ))}
        </div>
      </div>

      <div className={`p-4 ${sceneSurfaceClasses.subPanel}`}>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3
              className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
            >
              {bundle.title}
            </h3>
            <p className={`mt-1 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
              {bundle.summary}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-brand bg-[var(--brand-color-primary)] px-4 py-2 text-[length:var(--type-button)] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] sm:min-h-[36px] ${sceneSurfaceClasses.focusRing}`}
          >
            <Copy className="h-4 w-4 shrink-0" aria-hidden />
            {copied ? '已复制' : '复制清单'}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className={`p-3.5 ${sceneSurfaceClasses.card}`}>
            <div className="mb-2 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
              <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>必买</p>
            </div>
            <ul className="space-y-1.5">
              {bundle.required.map((item) => (
                <li key={item} className={`flex items-start gap-2 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.text}`}>
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-primary)]" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className={`p-3.5 ${sceneSurfaceClasses.card}`}>
            <div className="mb-2 flex items-center gap-1.5">
              <Star className="h-4 w-4 shrink-0 text-[var(--brand-color-warning-text)]" aria-hidden />
              <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>推荐配置</p>
            </div>
            <ul className="space-y-1.5">
              {bundle.recommended.map((item) => (
                <li key={item} className={`flex items-start gap-2 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.text}`}>
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-warning)]" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className={`p-3.5 ${sceneSurfaceClasses.card}`}>
            <div className="mb-2 flex items-center gap-1.5">
              <ExternalLink className="h-4 w-4 shrink-0 text-[var(--brand-color-text-secondary)]" aria-hidden />
              <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>可选升级</p>
            </div>
            <ul className="space-y-1.5">
              {bundle.upgrades.map((item) => (
                <li key={item} className={`flex items-start gap-2 text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-text-quaternary)]" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {bundle.productLinks.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p className={`text-[length:var(--type-meta)] ${sceneSurfaceClasses.mutedText}`}>产品中心：</p>
            {bundle.productLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] sm:min-h-[36px] ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.focusRing}`}
              >
                {link.label}
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
              </Link>
            ))}
          </div>
        )}
      </div>

      <p className={`mt-3 text-[length:var(--type-meta)] ${sceneSurfaceClasses.mutedText}`}>
        仅供参考，具体品牌与货号请至产品中心选型；不同实验室和样本情况可能有所不同。
      </p>
    </section>
  );
}
