'use client';

import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import { BookmarkCheck, Check, Plus, Star, Trash2 } from 'lucide-react';
import {
  CORPORATE_INVOICE_REMINDER,
  normalizeInvoiceTaxId,
  normalizeInvoiceTitle,
  validateInvoiceProfileFields,
} from '@/lib/order-invoice';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface SavedInvoiceProfile {
  id: string;
  title: string;
  taxId: string;
  isDefault: boolean | number;
  updatedAt?: string;
}

function isDefaultProfile(profile: SavedInvoiceProfile): boolean {
  return profile.isDefault === true || profile.isDefault === 1;
}

function sortProfiles(list: SavedInvoiceProfile[]): SavedInvoiceProfile[] {
  return [...list].sort((a, b) => Number(isDefaultProfile(b)) - Number(isDefaultProfile(a)));
}

export interface InvoiceProfileSelectorProps {
  invoiceTitle: string;
  invoiceTaxId: string;
  onInvoiceTitleChange: (value: string) => void;
  onInvoiceTaxIdChange: (value: string) => void;
  fieldErrors?: { invoiceTitle?: string; invoiceTaxId?: string };
  invoiceError?: string;
  requireInvoice?: boolean;
  titleInputId?: string;
  taxIdInputId?: string;
  titleInputRef?: RefObject<HTMLInputElement | null>;
  taxIdInputRef?: RefObject<HTMLInputElement | null>;
  enableSavedProfiles?: boolean;
  className?: string;
}

export default function InvoiceProfileSelector({
  invoiceTitle,
  invoiceTaxId,
  onInvoiceTitleChange,
  onInvoiceTaxIdChange,
  fieldErrors,
  invoiceError,
  requireInvoice = true,
  titleInputId = 'checkout-invoice-title',
  taxIdInputId = 'checkout-invoice-tax-id',
  titleInputRef,
  taxIdInputRef,
  enableSavedProfiles = true,
  className = '',
}: InvoiceProfileSelectorProps) {
  const localTitleRef = useRef<HTMLInputElement>(null);
  const resolvedTitleRef = titleInputRef ?? localTitleRef;
  const [profiles, setProfiles] = useState<SavedInvoiceProfile[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [busyProfileId, setBusyProfileId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const userEditedRef = useRef(false);
  const autoFilledRef = useRef(false);
  const applyInitialDefaultProfile = useEffectEvent((preferred: SavedInvoiceProfile) => {
    if (
      !autoFilledRef.current
      && !userEditedRef.current
      && !invoiceTitle.trim()
      && !invoiceTaxId.trim()
    ) {
      autoFilledRef.current = true;
      onInvoiceTitleChange(preferred.title);
      onInvoiceTaxIdChange(preferred.taxId);
    }
  });

  useEffect(() => {
    if (!enableSavedProfiles) return;
    const controller = new AbortController();
    fetch('/api/invoice-profiles', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (controller.signal.aborted || !Array.isArray(data)) return;
        const list = sortProfiles(
          data.filter(
            (item): item is SavedInvoiceProfile =>
              Boolean(item && typeof item === 'object' && typeof (item as SavedInvoiceProfile).id === 'string'
                && typeof (item as SavedInvoiceProfile).title === 'string'
                && typeof (item as SavedInvoiceProfile).taxId === 'string'),
          ),
        );
        setProfiles(list);
        const preferred = list.find(isDefaultProfile) ?? list[0];
        if (preferred) {
          applyInitialDefaultProfile(preferred);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [enableSavedProfiles]);

  const normalizedTitle = normalizeInvoiceTitle(invoiceTitle);
  const normalizedTaxId = normalizeInvoiceTaxId(invoiceTaxId);
  const matchedProfile = profiles.find(
    (p) => normalizeInvoiceTitle(p.title) === normalizedTitle && normalizeInvoiceTaxId(p.taxId) === normalizedTaxId,
  ) ?? null;

  const selectProfile = (profile: SavedInvoiceProfile) => {
    userEditedRef.current = true;
    setConfirmDeleteId(null);
    setProfileNotice(null);
    onInvoiceTitleChange(profile.title);
    onInvoiceTaxIdChange(profile.taxId);
  };

  const handleStartNewProfile = () => {
    userEditedRef.current = true;
    setConfirmDeleteId(null);
    setProfileNotice(null);
    onInvoiceTitleChange('');
    onInvoiceTaxIdChange('');
    resolvedTitleRef.current?.focus();
  };

  const handleSaveCurrentProfile = async () => {
    setProfileNotice(null);
    const validated = validateInvoiceProfileFields({
      invoiceTitle,
      invoiceTaxId,
    });
    if (!validated.ok) {
      setProfileNotice({ tone: 'error', text: validated.error });
      if (validated.field === 'invoiceTitle') resolvedTitleRef.current?.focus();
      else taxIdInputRef?.current?.focus();
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch('/api/invoice-profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: validated.invoiceTitle,
          taxId: validated.invoiceTaxId,
          isDefault: profiles.length === 0,
        }),
      });
      const data = await res.json().catch(() => ({})) as SavedInvoiceProfile & { error?: string };
      if (!res.ok) {
        setProfileNotice({ tone: 'error', text: data.error || '保存发票抬头失败' });
        return;
      }
      onInvoiceTitleChange(data.title || validated.invoiceTitle);
      onInvoiceTaxIdChange(data.taxId || validated.invoiceTaxId);
      setProfiles((prev) => {
        const nextBase = isDefaultProfile(data)
          ? prev.map((item) => ({ ...item, isDefault: false }))
          : prev;
        const filtered = nextBase.filter((item) => item.id !== data.id);
        return sortProfiles([data, ...filtered]);
      });
      setProfileNotice({ tone: 'success', text: '已保存至常用发票抬头，下次下单可直接选用' });
    } catch {
      setProfileNotice({ tone: 'error', text: '保存发票抬头失败，请稍后重试' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSetDefault = async (profileId: string) => {
    setBusyProfileId(profileId);
    setProfileNotice(null);
    try {
      const res = await fetch(`/api/invoice-profiles/${encodeURIComponent(profileId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isDefault: true }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        setProfileNotice({ tone: 'error', text: data.error || '设置默认抬头失败' });
        return;
      }
      setProfiles((prev) =>
        sortProfiles(prev.map((item) => ({ ...item, isDefault: item.id === profileId }))),
      );
    } catch {
      setProfileNotice({ tone: 'error', text: '设置默认抬头失败' });
    } finally {
      setBusyProfileId(null);
    }
  };

  const handleDeleteProfile = async (profileId: string) => {
    setBusyProfileId(profileId);
    setProfileNotice(null);
    try {
      const res = await fetch(`/api/invoice-profiles/${encodeURIComponent(profileId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        setProfileNotice({ tone: 'error', text: data.error || '删除发票抬头失败' });
        return;
      }
      setConfirmDeleteId(null);
      const reload = await fetch('/api/invoice-profiles').then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (Array.isArray(reload)) {
        setProfiles(sortProfiles(reload as SavedInvoiceProfile[]));
      } else {
        setProfiles((prev) => prev.filter((item) => item.id !== profileId));
      }
    } catch {
      setProfileNotice({ tone: 'error', text: '删除发票抬头失败' });
    } finally {
      setBusyProfileId(null);
    }
  };

  return (
    <div className={`space-y-3.5 ${className}`} data-testid="invoice-profile-selector">
      <div className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3">
        <p className="text-[length:var(--type-meta)] leading-5 text-[var(--brand-color-warning-text)]">
          {CORPORATE_INVOICE_REMINDER}
        </p>
      </div>

      {enableSavedProfiles && profiles.length > 0 && (
        <div className="space-y-2" data-testid="saved-invoice-profiles">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
              已保存发票抬头
            </span>
            {matchedProfile && (
              <button
                type="button"
                onClick={handleStartNewProfile}
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-[var(--brand-border-radius-sm)] px-2 text-[length:var(--type-meta)] font-medium lg:min-h-8 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                <span>填写新发票抬头</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {profiles.map((profile) => {
              const selected = matchedProfile?.id === profile.id;
              const isDefault = isDefaultProfile(profile);
              const isBusy = busyProfileId === profile.id;
              const confirmingDelete = confirmDeleteId === profile.id;

              return (
                <div
                  key={profile.id}
                  data-testid={`saved-invoice-card-${profile.id}`}
                  className={`flex flex-col justify-between gap-2 rounded-[var(--brand-border-radius)] border p-3 transition-colors ${
                    selected
                      ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-bg-hover)]'
                      : 'border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] hover:border-[var(--brand-color-primary-border-hover)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectProfile(profile)}
                    className={`flex min-h-[44px] w-full flex-col items-start gap-1 text-left ${uiSurfaces.focusRing}`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">
                        {selected && <Check aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${uiSurfaces.textInteractive}`} />}
                        <span className="break-words">{profile.title}</span>
                      </span>
                      {isDefault && (
                        <span className="shrink-0 whitespace-nowrap rounded-[var(--brand-border-radius-xs)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-1.5 py-0.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-success-text)]">
                          默认
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[length:var(--type-card-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                      {profile.taxId}
                    </span>
                  </button>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--brand-color-hairline)] pt-1.5 text-[length:var(--type-card-meta)]">
                    {!isDefault && !confirmingDelete && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSetDefault(profile.id)}
                        className={`inline-flex min-h-[44px] items-center gap-1 px-1.5 lg:min-h-7 ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                      >
                        <Star aria-hidden="true" className="h-3 w-3" />
                        <span>设为默认</span>
                      </button>
                    )}
                    {confirmingDelete ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteProfile(profile.id)}
                          className={`inline-flex min-h-[44px] items-center gap-1 px-1.5 font-medium text-[var(--brand-color-error-text)] lg:min-h-7 ${uiSurfaces.focusRing}`}
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className={`inline-flex min-h-[44px] items-center px-1.5 text-[var(--brand-color-text-secondary)] lg:min-h-7 ${uiSurfaces.focusRing}`}
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(profile.id)}
                        aria-label={`移除常用抬头 ${profile.title}`}
                        className={`inline-flex min-h-[44px] items-center gap-1 px-1.5 text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-error-text)] lg:min-h-7 ${uiSurfaces.focusRing}`}
                      >
                        <Trash2 aria-hidden="true" className="h-3 w-3" />
                        <span>删除</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label htmlFor={titleInputId} className="block space-y-1.5">
          <span className="block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
            发票抬头 {requireInvoice && <span className="text-[var(--brand-color-error-text)]">*</span>}
          </span>
          <input
            id={titleInputId}
            ref={resolvedTitleRef}
            type="text"
            value={invoiceTitle}
            onChange={(event) => {
              userEditedRef.current = true;
              if (profileNotice) setProfileNotice(null);
              onInvoiceTitleChange(event.target.value);
            }}
            placeholder="请填写完整的单位、学校或公司全称"
            aria-label="发票抬头"
            aria-invalid={Boolean(fieldErrors?.invoiceTitle)}
            className={`min-h-[44px] w-full px-3 text-[length:var(--type-body)] ${uiSurfaces.input}`}
          />
          {fieldErrors?.invoiceTitle && (
            <span className="block text-[length:var(--type-meta)] text-[var(--brand-color-error-text)]" role="alert">
              {fieldErrors.invoiceTitle}
            </span>
          )}
        </label>

        <label htmlFor={taxIdInputId} className="block space-y-1.5">
          <span className="block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
            统一社会信用代码（税号） {requireInvoice && <span className="text-[var(--brand-color-error-text)]">*</span>}
          </span>
          <input
            id={taxIdInputId}
            ref={taxIdInputRef}
            type="text"
            value={invoiceTaxId}
            onChange={(event) => {
              userEditedRef.current = true;
              if (profileNotice) setProfileNotice(null);
              onInvoiceTaxIdChange(event.target.value);
            }}
            placeholder="示例：91000000000000000X"
            aria-label="统一社会信用代码（税号）"
            aria-invalid={Boolean(fieldErrors?.invoiceTaxId)}
            className={`min-h-[44px] w-full px-3 font-mono text-[length:var(--type-body)] uppercase tabular-nums ${uiSurfaces.input}`}
          />
          <span className="block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
            请填写 18 位统一社会信用代码（纳税人识别号 / 税号）
          </span>
          {fieldErrors?.invoiceTaxId && (
            <span className="block text-[length:var(--type-meta)] text-[var(--brand-color-error-text)]" role="alert">
              {fieldErrors.invoiceTaxId}
            </span>
          )}
        </label>
      </div>

      {invoiceError && (
        <p className="text-[length:var(--type-meta)] text-[var(--brand-color-error-text)]" role="alert">
          {invoiceError}
        </p>
      )}

      {enableSavedProfiles && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          {matchedProfile ? (
            <span className="inline-flex items-center gap-1.5 text-[length:var(--type-meta)] text-[var(--brand-color-success-text)]">
              <BookmarkCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>已选用已保存的发票抬头</span>
            </span>
          ) : (
            <button
              type="button"
              disabled={savingProfile}
              onClick={() => void handleSaveCurrentProfile()}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-3.5 py-1.5 text-[length:var(--type-button)] font-medium transition-colors hover:bg-[var(--brand-color-bg-hover)] disabled:opacity-60 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
            >
              <BookmarkCheck aria-hidden="true" className="h-4 w-4" />
              <span>{savingProfile ? '保存中…' : '保存此发票抬头'}</span>
            </button>
          )}

          {profileNotice && (
            <span
              role={profileNotice.tone === 'error' ? 'alert' : 'status'}
              className={`text-[length:var(--type-meta)] ${
                profileNotice.tone === 'error'
                  ? 'text-[var(--brand-color-error-text)]'
                  : 'text-[var(--brand-color-success-text)]'
              }`}
            >
              {profileNotice.text}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
