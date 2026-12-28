'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import LegalConsentChecklist from '@/components/legal/LegalConsentChecklist';
import { formatOrderPaymentMethod } from '@/data/payment-methods';
import { formatYuanFromCents } from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface OrderSubmitPreviewLine {
  key: string;
  name: string;
  brand?: string | null;
  catalogNumber?: string | null;
  spec?: string | null;
  quantity: number;
  unitPrice: number;
  finalLineTotal: number;
  isAddon?: boolean;
}

export interface OrderSubmitPreviewInquiryLine {
  name: string;
  brand: string;
  catalogNumber: string;
  quantity: number;
  price: number | null;
}

export interface OrderSubmitPreview {
  paymentMethod: string;
  fullyPaidByBluePoints?: boolean;
  invoiceTitle?: string | null;
  invoiceTaxId?: string | null;
  recipient?: {
    name: string;
    phone: string;
    address: string;
    institution?: string | null;
  } | null;
  lines: OrderSubmitPreviewLine[];
  inquiryLines?: OrderSubmitPreviewInquiryLine[];
  summary: {
    subtotal: number;
    promoDiscount: number;
    couponLabel?: string | null;
    couponAmount?: number;
    shippingEnabled?: boolean;
    shippingFee: number;
    platformFee: number;
    transferFee: number;
    pointsDiscount: number;
    total: number;
  };
}

export type LegalConsentModalProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: (acceptedIds: string[]) => void;
  submitting?: boolean;
  orderPreview?: OrderSubmitPreview | null;
};

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(value);
}

export default function LegalConsentModal({
  open,
  onClose,
  onConfirm,
  submitting = false,
  orderPreview = null,
}: LegalConsentModalProps) {
  const [acceptedIds, setAcceptedIds] = useState<string[]>([]);
  const [requiredIds, setRequiredIds] = useState<string[] | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) {
      setAcceptedIds([]);
      setRequiredIds(null);
    }
  }, [open]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, submitting]);

  if (!open) return null;

  const canConfirm = requiredIds !== null && requiredIds.every((id) => acceptedIds.includes(id));
  const hasPreview = Boolean(orderPreview);
  const titleText = hasPreview ? '核对订单明细与发票抬头' : '确认采购协议';
  const subtitleText = hasPreview
    ? '提交订单前请核对商品明细、开票抬头与采购协议。'
    : '提交订单前请阅读并同意下列条款与协议。';

  return (
    <div className="fixed inset-0 z-site-overlay flex items-end justify-center p-3 sm:items-center sm:p-4">
      <button
        type="button"
        className={`absolute inset-0 ${uiSurfaces.modalBackdrop}`}
        aria-label="关闭"
        onClick={() => {
          if (!submitting) onClose();
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-consent-title"
        className={`relative flex max-h-[88vh] w-full flex-col overflow-hidden rounded-[var(--brand-border-radius-lg)] ${
          hasPreview ? 'max-w-2xl' : 'max-w-lg'
        } ${uiSurfaces.modal}`}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--brand-color-hairline)] px-5 py-4 sm:px-6">
          <div>
            <h2 id="legal-consent-title" className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
              {titleText}
            </h2>
            <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
              {subtitleText}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="关闭窗口"
            className={`${uiSurfaces.buttonGhost} h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 p-0 ${uiSurfaces.focusRing}`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 tabular-nums sm:px-6">
          {orderPreview && (
            <>
              {/* Invoice & Payment Summary */}
              <section
                aria-label="开票与付款信息"
                data-testid="order-confirm-invoice-section"
                className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-3.5"
              >
                <div className="grid grid-cols-1 gap-2.5 text-[length:var(--type-card-body)] sm:grid-cols-2">
                  <div>
                    <span className="block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                      付款方式
                    </span>
                    <span className="mt-0.5 block font-medium text-[var(--brand-color-text)]">
                      {formatOrderPaymentMethod(orderPreview.paymentMethod) || orderPreview.paymentMethod}
                    </span>
                  </div>

                  {orderPreview.fullyPaidByBluePoints ? (
                    <div>
                      <span className="block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                        开票说明
                      </span>
                      <span className="mt-0.5 block text-[var(--brand-color-text)]">
                        蓝色积分全额支付（应付 ¥0.00，无需填写发票抬头）
                      </span>
                    </div>
                  ) : (
                    <>
                      <div>
                        <span className="block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                          发票抬头
                        </span>
                        <span className="mt-0.5 block break-words font-medium text-[var(--brand-color-text)]">
                          {orderPreview.invoiceTitle || '—'}
                        </span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                          统一社会信用代码（税号）
                        </span>
                        <span className="mt-0.5 block font-mono text-[var(--brand-color-text)]">
                          {orderPreview.invoiceTaxId || '—'}
                        </span>
                      </div>
                    </>
                  )}

                  {orderPreview.recipient && (
                    <div className="border-t border-[var(--brand-color-hairline)] pt-2 sm:col-span-2">
                      <span className="block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                        收货信息
                      </span>
                      <span className="mt-0.5 block break-words text-[var(--brand-color-text)]">
                        {orderPreview.recipient.name} · {orderPreview.recipient.phone}
                        {' — '}
                        {orderPreview.recipient.institution ? `${orderPreview.recipient.institution} · ` : ''}
                        {orderPreview.recipient.address}
                      </span>
                    </div>
                  )}
                </div>
              </section>

              {/* Order Lines & Amounts */}
              <section
                aria-label="订单明细"
                data-testid="order-confirm-items-section"
                className="overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)]"
              >
                <div className="flex items-center justify-between border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5">
                  <span className="text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                    订单明细（{orderPreview.lines.reduce((sum, item) => sum + item.quantity, 0)} 件）
                  </span>
                  <span className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                    应付 {formatYuanFromCents(Math.round(orderPreview.summary.total * 100))}
                  </span>
                </div>

                <div className="max-h-52 divide-y divide-[var(--brand-color-hairline)] overflow-y-auto">
                  {orderPreview.lines.map((line) => {
                    const metaText = [line.brand, line.catalogNumber, line.spec].filter(Boolean).join(' · ');
                    return (
                      <div key={line.key} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[length:var(--type-card-body)]">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="break-words font-medium text-[var(--brand-color-text)]">
                              {line.name}
                            </span>
                            {line.isAddon && (
                              <span className="rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-1.5 py-0.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-warning-text)]">
                                优惠加购
                              </span>
                            )}
                          </div>
                          {metaText && (
                            <p className="mt-0.5 font-mono text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                              {metaText}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-medium text-[var(--brand-color-text)]">
                            {formatCurrency(line.finalLineTotal)}
                          </p>
                          <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                            {formatCurrency(line.unitPrice)} × {line.quantity}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-1.5 border-t border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-3 text-[length:var(--type-meta)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--brand-color-text-secondary)]">商品金额</span>
                    <span className="text-[var(--brand-color-text)]">{formatCurrency(orderPreview.summary.subtotal)}</span>
                  </div>
                  {orderPreview.summary.promoDiscount !== 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--brand-color-text-secondary)]">
                        {orderPreview.summary.promoDiscount > 0 ? '活动优惠' : '活动调整'}
                      </span>
                      <span className={orderPreview.summary.promoDiscount > 0 ? 'text-[var(--brand-color-error-text)]' : 'text-[var(--brand-color-text)]'}>
                        {orderPreview.summary.promoDiscount > 0 ? '−' : '+'}
                        {formatCurrency(Math.abs(orderPreview.summary.promoDiscount))}
                      </span>
                    </div>
                  )}
                  {orderPreview.summary.couponLabel && (orderPreview.summary.couponAmount ?? 0) !== 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--brand-color-text-secondary)]">{orderPreview.summary.couponLabel}</span>
                      <span className="text-[var(--brand-color-error-text)]">
                        −{formatCurrency(Math.abs(orderPreview.summary.couponAmount ?? 0))}
                      </span>
                    </div>
                  )}
                  {(orderPreview.summary.shippingEnabled || orderPreview.summary.shippingFee > 0) && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--brand-color-text-secondary)]">运费</span>
                      <span className={orderPreview.summary.shippingFee === 0 ? 'text-[var(--brand-color-success-text)]' : 'text-[var(--brand-color-text)]'}>
                        {orderPreview.summary.shippingFee === 0 ? '免运费' : `+${formatCurrency(orderPreview.summary.shippingFee)}`}
                      </span>
                    </div>
                  )}
                  {orderPreview.summary.platformFee > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--brand-color-text-secondary)]">支付服务费</span>
                      <span className="text-[var(--brand-color-text)]">+{formatCurrency(orderPreview.summary.platformFee)}</span>
                    </div>
                  )}
                  {orderPreview.summary.transferFee > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--brand-color-text-secondary)]">其他服务费</span>
                      <span className="text-[var(--brand-color-text)]">+{formatCurrency(orderPreview.summary.transferFee)}</span>
                    </div>
                  )}
                  {orderPreview.summary.pointsDiscount > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--brand-color-text-secondary)]">积分抵扣</span>
                      <span className="text-[var(--brand-color-error-text)]">−{formatCurrency(orderPreview.summary.pointsDiscount)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 border-t border-[var(--brand-color-hairline)] pt-2 text-[length:var(--type-card-body)] font-medium">
                    <span className="text-[var(--brand-color-text)]">应付总额</span>
                    <span className={uiSurfaces.textInteractive}>
                      {formatYuanFromCents(Math.round(orderPreview.summary.total * 100))}
                    </span>
                  </div>
                </div>
              </section>

              {(orderPreview.inquiryLines?.length ?? 0) > 0 && (
                <section
                  aria-label="需询价产品清单"
                  className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3.5"
                >
                  <p className="text-[length:var(--type-meta)] font-medium text-[var(--brand-color-warning-text)]">
                    以下产品需询价（不计入现货订单金额，提交后将跳转至询价页继续完善）
                  </p>
                  <ul className="mt-2 space-y-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text)]">
                    {orderPreview.inquiryLines!.map((item, idx) => (
                      <li key={`${item.catalogNumber}-${idx}`} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate">
                          {item.name}（{item.brand} · {item.catalogNumber}）
                        </span>
                        <span className="shrink-0 font-mono text-[var(--brand-color-text-secondary)]">
                          × {item.quantity}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}

          <div>
            {hasPreview && (
              <p className="mb-2 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                采购协议确认
              </p>
            )}
            <LegalConsentChecklist
              context="checkout"
              acceptedIds={acceptedIds}
              onChange={setAcceptedIds}
              onRequiredIdsChange={setRequiredIds}
            />
          </div>
        </div>

        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-container)] px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className={`${uiSurfaces.buttonGhost} min-h-[44px] w-full sm:w-auto`}
          >
            {hasPreview ? '返回修改' : '取消'}
          </button>
          <button
            type="button"
            disabled={!canConfirm || submitting}
            onClick={() => onConfirm(acceptedIds)}
            className={`${uiSurfaces.buttonPrimary} min-h-[44px] w-full sm:w-auto`}
          >
            {submitting ? '提交中...' : '同意并提交订单'}
          </button>
        </div>
      </div>
    </div>
  );
}
