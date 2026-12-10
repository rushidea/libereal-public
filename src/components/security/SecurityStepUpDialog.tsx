'use client';

import { useEffect, useRef, useState } from 'react';
import { Mail, MessageSquare, ShieldCheck, X } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import OtpCodeInput from '@/components/security/OtpCodeInput';
import { useModalFocus } from '@/hooks/useModalFocus';

type StepUpMethod = 'totp' | 'sms' | 'email' | 'staging_test';
type StepUpAction = 'password_change' | 'password_setup' | 'passkey_add' | 'passkey_delete' | 'mfa_disable' | 'recovery_codes' | 'security_session_revoke' | 'security_device_remove' | 'admin_mfa_policy' | 'admin_sensitive' | 'organization_permissions';

type Props = {
  open: boolean;
  action: StepUpAction;
  title: string;
  description: string;
  onCancel: () => void;
  onVerified: (grantToken: string) => void;
};

type Availability = { methods: StepUpMethod[]; preferredMethod: StepUpMethod | null };

export default function SecurityStepUpDialog({ open, ...props }: Props) {
  return open ? <SecurityStepUpChallenge key={props.action} {...props} /> : null;
}

function SecurityStepUpChallenge({ action, title, description, onCancel, onVerified }: Omit<Props, 'open'>) {
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [method, setMethod] = useState<StepUpMethod>('totp');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const requests = useRef<AbortController | null>(null);
  const operationPending = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(true, dialogRef, () => { if (!operationPending.current) onCancel(); });

  useEffect(() => {
    const controller = new AbortController();
    requests.current = controller;
    const { signal } = controller;
    void fetch(`/api/auth/security/step-up?action=${encodeURIComponent(action)}`, { cache: 'no-store', signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null) as Availability & { error?: string } | null;
        if (signal.aborted) return;
        if (!response.ok) throw new Error(data?.error || '可用的验证方式暂时无法读取');
        const methods = Array.isArray(data?.methods) ? data.methods : [];
        const preferredMethod = data?.preferredMethod && methods.includes(data.preferredMethod) ? data.preferredMethod : methods[0] ?? null;
        setAvailability({ methods, preferredMethod });
        if (preferredMethod) setMethod(preferredMethod);
      })
      .catch((reason: unknown) => {
        if (!signal.aborted) setError(reason instanceof Error ? reason.message : '可用的验证方式暂时无法读取');
      });
    return () => controller.abort();
  }, [action]);

  const methodLabel = method === 'staging_test' ? '固定测试口令' : method === 'totp' ? '验证器应用中的验证码' : method === 'sms' ? '短信验证码' : '邮箱验证码';
  const safeMethods = availability?.methods ?? [];
  const begin = async () => {
    const signal = requests.current?.signal;
    if (operationPending.current || !signal || signal.aborted) return;
    operationPending.current = true;
    setWorking(true);
    setError('');
    try {
      const response = await fetch('/api/auth/security/step-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, method }),
        signal,
      });
      const data = await response.json().catch(() => null) as { challengeId?: string; error?: string } | null;
      if (signal.aborted) return;
      if (!response.ok || !data?.challengeId) throw new Error(data?.error || '无法开始身份验证');
      setChallengeId(data.challengeId);
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : '无法开始身份验证');
    } finally {
      operationPending.current = false;
      if (!signal.aborted) setWorking(false);
    }
  };

  const verify = async () => {
    const signal = requests.current?.signal;
    if (operationPending.current || !signal || signal.aborted) return;
    if (!challengeId || !/^\d{6}$/.test(code)) {
      setError('请输入 6 位验证码。');
      return;
    }
    operationPending.current = true;
    setWorking(true);
    setError('');
    try {
      const response = await fetch('/api/auth/security/step-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, method, challengeId, code }),
        signal,
      });
      const data = await response.json().catch(() => null) as { grantToken?: string; error?: string } | null;
      if (signal.aborted) return;
      if (!response.ok || !data?.grantToken) {
        if (response.status === 410 || response.status === 429) { setChallengeId(''); setCode(''); }
        throw new Error(data?.error || '身份验证失败');
      }
      onVerified(data.grantToken);
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : '身份验证失败');
    } finally {
      operationPending.current = false;
      if (!signal.aborted) setWorking(false);
    }
  };

  return (
    <div className={`fixed inset-0 z-site-overlay flex items-end justify-center overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-[calc(var(--site-header-height)+var(--site-header-gap)+1rem)] sm:items-center sm:p-6 ${uiSurfaces.modalBackdrop}`} role="presentation">
      <button type="button" disabled={working} tabIndex={-1} aria-hidden="true" className="absolute inset-0 cursor-default" onClick={onCancel} />
      <div ref={dialogRef} tabIndex={-1} className={`relative z-10 w-full max-w-md overflow-hidden rounded-t-[var(--brand-border-radius-lg)] sm:rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.modal}`} role="dialog" aria-modal="true" aria-labelledby="security-step-up-title" aria-describedby="security-step-up-description">
        <div className="flex items-start gap-3 border-b border-[var(--brand-color-border)] px-5 py-4 sm:px-6">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--brand-border-radius)] bg-[var(--brand-color-info-bg)] text-[var(--brand-color-info-text)]" aria-hidden="true"><ShieldCheck size={19} /></div>
          <div className="min-w-0 flex-1">
            <h2 id="security-step-up-title" className={`text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>{title}</h2>
            <p id="security-step-up-description" className={`mt-1 text-[length:var(--type-body)] leading-6 ${uiSurfaces.textSecondary}`}>{description}</p>
          </div>
          <button type="button" onClick={onCancel} disabled={working} className={`grid min-h-[44px] min-w-[44px] place-items-center rounded-full ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing} disabled:opacity-50`} aria-label="关闭验证窗口"><X size={18} /></button>
        </div>
        <div className="px-5 py-5 sm:px-6 sm:py-6">
          <p role="status" className="sr-only">{working ? (challengeId ? '正在验证…' : '正在准备验证…') : ''}</p>
          {!availability ? (error ? <p className={uiSurfaces.statusError} role="alert">{error}</p> : <p role="status" className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>正在读取可用验证方式…</p>) : safeMethods.length === 0 ? <p className={uiSurfaces.statusError}>尚未设置可用的验证方式。请先验证手机或邮箱，或在账户安全中设置验证器应用。</p> : (
            <>
              <p id="security-step-up-method" className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>验证方式</p>
              <div role="group" aria-labelledby="security-step-up-method" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {safeMethods.map((item) => (
                  <button key={item} type="button" aria-pressed={method === item} disabled={working} onClick={() => { setMethod(item); setChallengeId(''); setCode(''); setError(''); }} className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[length:var(--type-button)] font-medium ${uiSurfaces.focusRing} ${method === item ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-[var(--brand-color-border)] bg-transparent text-[var(--brand-color-text-secondary)]'}`}>
                    {item === 'totp' || item === 'staging_test' ? <ShieldCheck size={15} /> : item === 'sms' ? <MessageSquare size={15} /> : <Mail size={15} />}{item === 'staging_test' ? '测试口令' : item === 'totp' ? '验证器应用' : item === 'sms' ? '手机短信' : '邮箱验证码'}
                  </button>
                ))}
              </div>
              {method === 'totp' && <p className={`mt-2 text-xs ${uiSurfaces.textSecondary}`}>建议优先使用验证器应用。</p>}
              {method === 'staging_test' && <p className={`mt-2 text-xs ${uiSurfaces.textSecondary}`}>当前为测试环境，使用固定测试口令，不发送短信或邮件。业务审批要求不变。</p>}
              {!challengeId ? (
                <button type="button" onClick={() => void begin()} disabled={working} className={`mt-5 w-full ${uiSurfaces.primaryButton} disabled:opacity-60`}>{working ? '准备中…' : method === 'totp' || method === 'staging_test' ? '开始验证' : `发送${methodLabel}`}</button>
              ) : (
                <form onSubmit={(event) => { event.preventDefault(); void verify(); }} aria-busy={working}>
                  <label htmlFor="security-step-up-code" className={`mt-5 block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>{methodLabel}</label>
                  {method === 'staging_test' ? (
                    <input id="security-step-up-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus readOnly={working} maxLength={6} placeholder="输入 6 位验证码" className={`mt-2 w-full px-3 py-3 text-center text-lg font-semibold tracking-[0.35em] ${uiSurfaces.input}`} />
                  ) : (
                    <OtpCodeInput id="security-step-up-code" value={code} onChange={setCode} autoFocus readOnly={working} invalid={Boolean(error)} describedBy={error ? 'security-step-up-code-error' : undefined} className="mt-2" />
                  )}
                  {error && <p id="security-step-up-code-error" className={`mt-3 ${uiSurfaces.statusError}`} role="alert">{error}</p>}
                  <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onCancel} disabled={working} className={`min-h-[44px] w-full text-[length:var(--type-button)] sm:w-auto ${uiSurfaces.button}`}>取消</button><button type="submit" disabled={working || code.length !== 6} className={`min-h-[44px] w-full text-[length:var(--type-button)] sm:w-auto ${uiSurfaces.primaryButton} disabled:opacity-60`}>{working ? '验证中…' : '验证并继续'}</button></div>
                </form>
              )}
              {!challengeId && error && <p className={`mt-3 ${uiSurfaces.statusError}`} role="alert">{error}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
