'use client';

import { useState } from 'react';
import { X, MapPin } from 'lucide-react';
import { formatPoints } from '@/lib/points';
import { KeyValueList, LoadingButton } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface Variant {
  name: string;
  cost: number;
}

interface Product {
  id: string;
  name: string;
  category: string;
  pointsCost: number;
  metadata?: string | null;
}

interface Props {
  product: Product;
  variantIndex?: number;
  onConfirm: (shippingInfo?: { name: string; phone: string; address: string }, variantIndex?: number) => Promise<void>;
  onCancel: () => void;
}

function parseVariants(metadata: string | null | undefined): Variant[] {
  if (!metadata) return [];
  try {
    const meta = JSON.parse(metadata);
    if (Array.isArray(meta.variants)) {
      return meta.variants
        .filter((v: unknown): v is { name: string; cost: number } => {
          if (!v || typeof v !== 'object') return false;
          const record = v as Record<string, unknown>;
          return (
            typeof record.name === 'string' &&
            record.name.trim().length > 0 &&
            typeof record.cost === 'number' &&
            Number.isSafeInteger(record.cost) &&
            record.cost > 0
          );
        })
        .slice(0, 3);
    }
  } catch {}
  return [];
}

export default function RedemptionForm({ product, variantIndex, onConfirm, onCancel }: Props) {
  const requiresShipping = product.category === 'physical';
  const variants = parseVariants(product.metadata);
  const activeVariant = variantIndex !== undefined && variants[variantIndex] ? variants[variantIndex] : null;
  const activeCost = activeVariant ? activeVariant.cost : product.pointsCost;
  const activeName = activeVariant ? activeVariant.name : null;

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleConfirm() {
    if (requiresShipping) {
      if (!name.trim() || !phone.trim() || !address.trim()) {
        setError('请完整填写收货信息');
        return;
      }
    }
    setSubmitting(true);
    setError('');
    try {
      await onConfirm(
        requiresShipping ? { name: name.trim(), phone: phone.trim(), address: address.trim() } : undefined,
        variantIndex
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : '兑换失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={`${uiSurfaces.overlay} ${uiSurfaces.modalBackdrop}`}>
      <div className={`${uiSurfaces.modal} w-full max-w-md rounded-brand p-6 shadow-[var(--shadow-panel-strong)]`}>
        <div className="flex items-start justify-between mb-4">
          <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>确认兑换</h3>
          <button type="button" onClick={onCancel} aria-label="关闭兑换窗口" className={`rounded-brand p-1 ${uiSurfaces.mutedText} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px]`}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={`mb-4 rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
          <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>商品</p>
          <p className={`mb-2 font-medium ${uiSurfaces.titleText}`}>
            {product.name}
            {activeName && <span className="ml-1.5 text-[length:var(--type-meta)] font-normal text-[var(--brand-color-text-interactive)] bg-white/70 px-1.5 py-0.5 rounded">{activeName}</span>}
          </p>
          <KeyValueList className="tabular-nums" items={[{ label: '消耗绿色积分', value: `${formatPoints(activeCost)} 绿分` }]} />
        </div>

        {requiresShipping && (
          <div className="space-y-3 mb-4">
            <p className={`flex items-center gap-1.5 text-[length:var(--type-body)] font-medium ${uiSurfaces.text}`}>
              <MapPin className="w-3.5 h-3.5" /> 收货信息（实物需要）
            </p>
            <div>
              <label className={`mb-1 block text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>收件人</label>
              <input type="text" value={name} onChange={e => setName(e.target.value)}
                placeholder="姓名" className={`w-full ${uiSurfaces.input} rounded-brand px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.focusRing} min-h-[44px]`} />
            </div>
            <div>
              <label className={`mb-1 block text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>联系电话</label>
              <input type="tel" value={phone} onChange={e => setPhone(e.target.value)}
                placeholder="手机号" className={`w-full ${uiSurfaces.input} rounded-brand px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.focusRing} min-h-[44px]`} />
            </div>
            <div>
              <label className={`mb-1 block text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>收货地址</label>
              <textarea value={address} onChange={e => setAddress(e.target.value)} rows={2}
                placeholder="详细地址（省市区+街道+门牌号）" className={`w-full ${uiSurfaces.input} rounded-brand px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.focusRing} min-h-[44px]`} />
            </div>
          </div>
        )}

        {!requiresShipping && (
          <div className={`mb-4 rounded-brand-lg p-3 ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
            <p className="font-medium mb-1">数字商品说明</p>
            <p>兑换成功后，相应权益将自动发放到您的账户，无需物流。</p>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-3 rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] p-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">
            {error}
          </div>
        )}

        <div className="flex gap-2">
          <button onClick={onCancel}
            className={`min-h-11 flex-1 rounded-brand border ${uiSurfaces.border} py-2.5 text-[length:var(--type-body)] font-medium ${uiSurfaces.text} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing} min-w-[44px]`}>
            取消
          </button>
          <LoadingButton onClick={handleConfirm} loading={submitting} className={`flex-1 ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>
            确认兑换
          </LoadingButton>
        </div>
      </div>
    </div>
  );
}
