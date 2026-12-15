'use client';

import { useEffect, useRef, useState } from 'react';
import { adminErrorMessage } from '@/components/admin/workbench';
import type { CatalogMatchResult } from '@/lib/pricing-adjustment-rules';
import type { SheetMatchDecision } from '@/lib/pricing-adjustment-sheet-matches';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { pricingJson, pricingPost } from './pricing-api';
import { pricingButton, pricingInput } from './pricing-display';
import { PRICING_API, type ReviewItem } from './types';

export type MatchDraft = {
  match?: CatalogMatchResult;
  verified?: CatalogMatchResult;
  brand: string;
  spec: string;
};

function sourceOf({ fields }: ReviewItem): SheetMatchDecision['source'] {
  const { catalogNumber, brand, spec, name } = fields;
  return { catalogNumber, brand, spec, name };
}

export function reviewKey(item: ReviewItem) {
  return JSON.stringify(sourceOf(item));
}

export function ReviewMatchControl({ item, draft, decision, disabled, onDraft, onDecision }: {
  item: ReviewItem;
  draft?: MatchDraft;
  decision?: SheetMatchDecision;
  disabled: boolean;
  onDraft: (draft: MatchDraft) => void;
  onDecision: (decision?: SheetMatchDecision) => void;
}) {
  const source = sourceOf(item);
  const current = draft ?? { brand: source.brand ?? '', spec: source.spec ?? '' };
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const brands = current.match?.candidateBrands ?? [];

  function selection(): SheetMatchDecision {
    return { source, brand: current.brand.trim(), spec: current.spec.trim(), manuallyResolved: true };
  }

  async function lookUp(verify: boolean) {
    if (disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(undefined);
    const { brand, spec, manuallyResolved } = selection();
    const catalogItem = verify ? { ...source, brand, spec, manuallyResolved } : source;
    try {
      const { ok, status, error, data } = await pricingJson<{ matches: CatalogMatchResult[] }>(`${PRICING_API}/match`, {
        ...pricingPost({ catalogItems: [catalogItem] }), signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const match = data?.matches?.[0];
      if (!ok || !match) {
        setError(adminErrorMessage(error, { status, fallback: '核对失败，请重试。' }));
        return;
      }
      if (verify) {
        onDraft({ ...current, verified: match });
        if (!match.matched) setError(match.ambiguous ? '仍有多个商品符合条件，请核对品牌和规格。' : '没有商品符合所选品牌和规格。');
      } else {
        onDraft({ ...current, match, verified: undefined, brand: match.candidateBrands?.length === 1 ? match.candidateBrands[0] : current.brand });
      }
    } catch {
      if (!controller.signal.aborted) setError('核对失败，请检查网络后重试。');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return (
    <div className="min-w-48 space-y-2">
      {item.productName && <p className={uiSurfaces.textSecondary}>库中匹配信息　{item.productName}</p>}
      {decision ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className={uiSurfaces.badgeInfo}>已确认匹配{decision.brand ? ` · ${decision.brand}` : ''}</span>
          <button type="button" className={pricingButton} disabled={disabled} onClick={() => onDecision(undefined)}>撤销匹配</button>
        </div>
      ) : !current.match ? (
        <button type="button" className={pricingButton} disabled={disabled || loading} onClick={() => void lookUp(false)}>
          {loading ? '正在查询…' : '核对匹配'}
        </button>
      ) : (
        <>
          {current.match.ambiguous && brands.length > 1 && (
            <label className="block space-y-1">
              <span>匹配品牌</span>
              <select className={pricingInput} value={current.brand} disabled={disabled || loading}
                onChange={event => onDraft({ ...current, brand: event.target.value, verified: undefined })}>
                <option value="">请选择品牌</option>
                {brands.map(brand => <option key={brand}>{brand}</option>)}
              </select>
            </label>
          )}
          {current.match.ambiguous && (
            <label className="block space-y-1">
              <span>匹配规格或规格货号（可选）</span>
              <input className={pricingInput} value={current.spec} disabled={disabled || loading}
                onChange={event => onDraft({ ...current, spec: event.target.value, verified: undefined })} />
            </label>
          )}
          {current.match.nameConflict && <p>表格商品名称与库中名称不一致。</p>}
          {current.verified?.matched ? (
            <>
              <p>选定商品　{current.verified.name}</p>
              <button type="button" className={pricingButton} disabled={disabled} onClick={() => onDecision(selection())}>确认匹配</button>
            </>
          ) : (
            <button type="button" className={pricingButton} disabled={disabled || loading || (brands.length > 1 && !current.brand)}
              onClick={() => void lookUp(true)}>{loading ? '正在核对…' : '核对所选商品'}</button>
          )}
        </>
      )}
      {error && <p role="alert" className="text-[var(--brand-color-error-text)]">{error}</p>}
    </div>
  );
}
