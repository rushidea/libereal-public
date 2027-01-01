'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { signOut, useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  LogOut,
  Minus,
  Phone,
  Plus,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { StepIndicator } from '@/components/ui/StepIndicator';
import { LoadingButton } from '@/components/ui/LoadingButton';
import OtpCodeInput from '@/components/security/OtpCodeInput';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import KycVerificationModal from '@/components/kyc/KycVerificationModal';
import { type KycDocType, type KycStatus } from '@/lib/kyc';
import {
  INSTITUTION_TYPE_PRESETS,
  getInstitutionFieldConfig,
  getMissingRequiredInstitutionFields,
  isSchoolInstitutionType,
} from '@/data/institution-profile';
import { sanitizeAuthCallbackUrl } from '@/lib/auth-callback-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type RegisterCompletePreviewState = {
  name?: string;
  email?: string;
  initialInstitutionType?: string;
  oauthLinked?: { google: boolean; wechat: boolean };
  hideChrome?: boolean;
};

const REGISTRATION_STEPS = ['创建账户', '完善机构资料', '完成'] as const;
const OTHER_TYPE_VALUE = '__other__';

function RegisterCompleteForm({ previewState }: { previewState?: RegisterCompletePreviewState }) {
  const router = useRouter();
  const { data: session, status: sessionStatus, update } = useSession();
  const searchParams = useSearchParams();
  const isPreview = Boolean(previewState);
  const returnPath = sanitizeAuthCallbackUrl(searchParams.get('callbackUrl'), '');

  const initialType = previewState?.initialInstitutionType ?? '高校';
  const isInitialPreset = (INSTITUTION_TYPE_PRESETS as readonly string[]).includes(initialType);

  const [selectedPreset, setSelectedPreset] = useState<string>(
    isInitialPreset ? initialType : OTHER_TYPE_VALUE,
  );
  const [form, setForm] = useState({
    phone: '',
    smsCode: '',
    institutionType: initialType,
    institutionName: '',
    institutionUnit: '',
    department: '',
    institutionFacility: '',
    piLab: '',
    showAffiliatedLab: false,
    affiliatedLab: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [previewNotice, setPreviewNotice] = useState('');
  const [smsSending, setSmsSending] = useState(false);
  const [smsCountdown, setSmsCountdown] = useState(0);
  const [oauthLinked, setOauthLinked] = useState(
    previewState?.oauthLinked ?? { google: false, wechat: false },
  );
  const [kycStatus, setKycStatus] = useState<KycStatus>('none');
  const [kycDocType, setKycDocType] = useState<KycDocType | null>(null);
  const [showKycModal, setShowKycModal] = useState(false);
  const [invitedInfo, setInvitedInfo] = useState<{
    inviterDisplayName: string;
    rewardPoints: number;
  } | null>(null);

  useEffect(() => {
    if (isPreview) return;
    if (sessionStatus === 'unauthenticated') {
      router.replace('/login?callbackUrl=%2Fregister%2Fcomplete');
      return;
    }
    if (sessionStatus === 'authenticated') {
      const user = session?.user;
      if (user?.role === 'admin' || user?.registrationStage !== 'email_verified') {
        router.replace(returnPath || '/account');
        return;
      }
      fetch('/api/profile')
        .then((res) => res.json())
        .then((data) => {
          if (data?.profile) {
            setOauthLinked({
              google: Boolean(data.profile.googleLinked),
              wechat: Boolean(data.profile.wechatLinked),
            });
            if (data.profile.kycStatus) {
              setKycStatus(data.profile.kycStatus as KycStatus);
            }
            if (data.profile.kycDocType) {
              setKycDocType(data.profile.kycDocType as KycDocType);
            }
            const invited = data.profile.invitedRegistration;
            if (invited) {
              setInvitedInfo({
                inviterDisplayName: invited.inviterDisplayName,
                rewardPoints: typeof invited.rewardPoints === 'number' ? invited.rewardPoints : 2000,
              });
              const prefill = invited.prefill ?? {};
              if (typeof prefill.institutionType === 'string' && prefill.institutionType.trim()) {
                const t = prefill.institutionType.trim();
                setSelectedPreset((INSTITUTION_TYPE_PRESETS as readonly string[]).includes(t) ? t : OTHER_TYPE_VALUE);
              }
              setForm((prev) => ({
                ...prev,
                phone: prev.phone.trim() ? prev.phone : (prefill.phone || ''),
                institutionType: (typeof prefill.institutionType === 'string' && prefill.institutionType.trim())
                  ? prefill.institutionType.trim()
                  : prev.institutionType,
                institutionName: prev.institutionName.trim() ? prev.institutionName : (prefill.institutionName || ''),
                institutionUnit: prev.institutionUnit.trim() ? prev.institutionUnit : (prefill.institutionUnit || ''),
                department: prev.department.trim() ? prev.department : (prefill.department || ''),
                institutionFacility: prev.institutionFacility.trim() ? prev.institutionFacility : (prefill.institutionFacility || ''),
                piLab: prev.piLab.trim() ? prev.piLab : (prefill.piLab || ''),
              }));
            }
          }
        })
        .catch(() => {});
    }
  }, [isPreview, returnPath, router, session, sessionStatus]);

  useEffect(() => {
    if (smsCountdown <= 0) return;
    const timer = window.setTimeout(() => setSmsCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [smsCountdown]);

  const phoneValid = /^1[3-9]\d{9}$/.test(form.phone.replace(/\D/g, ''));
  const smsCodeValid = /^\d{6}$/.test(form.smsCode.trim());
  const fieldConfig = useMemo(() => getInstitutionFieldConfig(form.institutionType), [form.institutionType]);
  const missingInstitutionFields = useMemo(
    () => getMissingRequiredInstitutionFields({
      institutionType: form.institutionType,
      institutionName: form.institutionName,
      institutionUnit: form.institutionUnit,
      department: form.department,
      institutionFacility: form.institutionFacility,
      piLab: form.piLab,
      affiliatedLab: form.affiliatedLab,
    }),
    [form],
  );
  const isInvited = Boolean(invitedInfo);
  const kycCompleted = kycStatus === 'pending' || kycStatus === 'approved';
  const canSubmit = phoneValid && smsCodeValid && missingInstitutionFields.length === 0 && (isInvited || kycCompleted);

  const hasInteracted = Boolean(
    form.phone
    || form.smsCode
    || form.institutionName
    || form.institutionUnit
    || form.department
    || form.institutionFacility
    || form.piLab
    || form.affiliatedLab
    || kycCompleted,
  );

  const submitBlockReason = useMemo(() => {
    if (!hasInteracted) return '';
    if (!phoneValid) return '请输入有效的中国大陆手机号';
    if (!smsCodeValid) return '请输入 6 位短信验证码';
    if (missingInstitutionFields.length > 0) return `请填写${missingInstitutionFields[0]}`;
    if (!isInvited && !kycCompleted) return '请先完成身份认证';
    return '';
  }, [hasInteracted, isInvited, kycCompleted, missingInstitutionFields, phoneValid, smsCodeValid]);

  const selectInstitutionPreset = (preset: string) => {
    setSelectedPreset(preset);
    if (preset === OTHER_TYPE_VALUE) {
      setForm((prev) => ({
        ...prev,
        institutionType: (INSTITUTION_TYPE_PRESETS as readonly string[]).includes(prev.institutionType)
          ? ''
          : prev.institutionType,
      }));
      return;
    }
    setForm((prev) => ({ ...prev, institutionType: preset }));
  };

  const sendSmsCode = async () => {
    setError('');
    setPreviewNotice('');
    if (!phoneValid) {
      setError('请先输入有效的中国大陆手机号');
      return;
    }
    if (isPreview) {
      setSmsCountdown(60);
      setPreviewNotice('预览模式：已模拟发送短信验证码（可输入任意 6 位数字体验）。');
      return;
    }
    setSmsSending(true);
    try {
      const res = await fetch('/api/auth/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: form.phone, purpose: 'register' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '验证码发送失败，请稍后重试');
        return;
      }
      setSmsCountdown(60);
    } catch {
      setError('验证码发送失败，请稍后重试');
    } finally {
      setSmsSending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setPreviewNotice('');
    if (!canSubmit) {
      setError(submitBlockReason || '请完整填写手机号、短信验证码和必填机构信息');
      return;
    }

    if (isPreview) {
      setPreviewNotice('预览模式：机构资料与手机验证校验通过，真实环境中将激活账户并前往「完成」。');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/register/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: form.phone,
          smsCode: form.smsCode,
          institutionType: form.institutionType,
          institutionName: form.institutionName,
          institutionUnit: form.institutionUnit,
          institutionDepartment: form.department,
          department: form.department,
          institutionFacility: form.institutionFacility,
          school: isSchoolInstitutionType(form.institutionType) ? form.institutionName : '',
          college: isSchoolInstitutionType(form.institutionType) ? form.institutionUnit : '',
          major: isSchoolInstitutionType(form.institutionType) ? form.department : '',
          building: isSchoolInstitutionType(form.institutionType) ? form.institutionFacility : '',
          piLab: form.piLab,
          affiliatedLab: form.affiliatedLab,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '提交失败，请重试');
        setLoading(false);
        return;
      }

      await update();
      const target = returnPath
        || (oauthLinked.google && oauthLinked.wechat ? '/account' : '/register/link');
      window.location.href = target;
    } catch {
      setError('网络错误，请稍后重试');
      setLoading(false);
    }
  };

  const phoneInputClass = `w-full min-h-[44px] rounded-brand pl-10 pr-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`;
  const fieldInputClass = `w-full min-h-[44px] rounded-brand px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`;

  const structuredFields = [
    { key: 'institutionName' as const, id: 'register-institution-name', spec: fieldConfig.name, autoComplete: 'organization' },
    { key: 'institutionUnit' as const, id: 'register-institution-unit', spec: fieldConfig.unit, autoComplete: 'off' },
    { key: 'department' as const, id: 'register-department', spec: fieldConfig.department, autoComplete: 'off' },
    { key: 'institutionFacility' as const, id: 'register-institution-facility', spec: fieldConfig.facility, autoComplete: 'off' },
  ];
  const requiredHierarchyFields = structuredFields.filter((field) => field.spec.required);
  const optionalHierarchyFields = structuredFields.filter((field) => !field.spec.required);

  if (!isPreview && (sessionStatus === 'loading' || sessionStatus === 'unauthenticated')) {
    return <AccountRecordLoading shape="detail" message="正在加载完善资料表单…" />;
  }

  const displayName = previewState?.name ?? session?.user?.name;
  const displayEmail = previewState?.email ?? session?.user?.email;

  const card = (
    <div className="w-full max-w-lg mx-auto">
      <div className="libereal-panel rounded-brand-lg p-5 sm:p-8">
        <StepIndicator
          steps={REGISTRATION_STEPS}
          currentStep={1}
          label="注册进度"
          className="mb-5"
        />

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-4 py-3">
          <div className="min-w-0">
            <p className={`text-xs ${uiSurfaces.mutedText}`}>当前登录账号（待完善资料）</p>
            <p className={`truncate text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
              {displayName ? `${displayName} · ` : ''}{displayEmail}
            </p>
          </div>
          {!isPreview && (
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: '/login' })}
              className={`${uiSurfaces.buttonGhost} min-h-[44px] px-3 text-xs flex items-center gap-1.5`}
            >
              <LogOut className="h-3.5 w-3.5" />
              退出登录
            </button>
          )}
        </div>

        <div className="mb-5">
          <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] mb-1 libereal-heading-balance">
            完善手机与机构资料
          </h1>
          <p className={`text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>
            验证手机号并填写所在单位信息后，即可开启询价、下单及会员价格。
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-5 flex items-center gap-2 rounded-brand border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)]">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {previewNotice && (
          <div className="mb-5 flex items-start gap-2 rounded-xl border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-color-info-text)]">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{previewNotice}</span>
          </div>
        )}

        <div className="mb-5 rounded-brand border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-color-text-secondary)]">
          手机号一年内可自助更换一次；机构与实验室信息提交后将锁定，如后续需变更可联系客服协助修改。
        </div>
        {invitedInfo && (
          <div className="mb-5 flex items-start gap-2 rounded-brand border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-color-text)]">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5 text-[var(--brand-color-success-text)]" />
            <span className="tabular-nums">
              您正在通过 {invitedInfo.inviterDisplayName} 的邀请注册，可先激活账户暂不认证；完成身份认证后双方将各获得 {invitedInfo.rewardPoints.toLocaleString('zh-CN')} 绿色积分。
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="register-phone" className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
              手机号 <span className="text-[var(--brand-color-error-text)]">*</span>
            </label>
            <div className="relative">
              <Phone className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${uiSurfaces.mutedText}`} />
              <input
                id="register-phone"
                type="tel"
                autoComplete="tel"
                required
                inputMode="tel"
                placeholder="13800000000"
                value={form.phone}
                onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
                className={`${phoneInputClass} tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="register-sms-code" className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
              短信验证码 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span>
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative min-w-0 flex-1">
                <OtpCodeInput
                  id="register-sms-code"
                  value={form.smsCode}
                  onChange={(code) => setForm((prev) => ({ ...prev, smsCode: code }))}
                  required
                  maxLength={6}
                  pattern={null}
                  autoComplete="one-time-code"
                  className="min-w-0 flex-1 tabular-nums"
                />
              </div>
              <LoadingButton
                type="button"
                onClick={sendSmsCode}
                loading={smsSending}
                loadingLabel="正在发送验证码"
                disabled={smsCountdown > 0 || !phoneValid}
                className={`w-full sm:w-auto shrink-0 tabular-nums ${uiSurfaces.buttonSecondary}`}
              >
                {smsCountdown > 0 ? `${smsCountdown}s` : '获取验证码'}
              </LoadingButton>
            </div>
          </div>

          <div className="pt-2">
            <span className={`block text-[length:var(--type-body)] font-medium mb-2 ${uiSurfaces.titleText}`}>
              机构类型 <span className="text-[var(--brand-color-error-text)]">*</span>
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="机构类型选择">
              {[...INSTITUTION_TYPE_PRESETS, OTHER_TYPE_VALUE].map((preset) => {
                const isOther = preset === OTHER_TYPE_VALUE;
                const label = isOther ? '其他' : preset;
                const active = selectedPreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectInstitutionPreset(preset)}
                    className={`min-h-[44px] rounded-brand px-4 text-[length:var(--type-button)] transition-colors ${uiSurfaces.focusRing} ${
                      active
                        ? uiSurfaces.buttonPrimary
                        : uiSurfaces.buttonSecondary
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {selectedPreset === OTHER_TYPE_VALUE && (
              <div className="mt-3">
                <label htmlFor="register-institution-type-custom" className={`block text-[length:var(--type-meta)] mb-1.5 ${uiSurfaces.mutedText}`}>
                  请填写自定义机构类型 <span className="text-[var(--brand-color-error-text)]">*</span>
                </label>
                <input
                  id="register-institution-type-custom"
                  type="text"
                  required
                  placeholder="例如：检测机构、第三方平台、协会"
                  value={form.institutionType}
                  onChange={(e) => setForm((prev) => ({ ...prev, institutionType: e.target.value }))}
                  className={fieldInputClass}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            {requiredHierarchyFields.map((field) => (
              <div key={field.key}>
                <label htmlFor={field.id} className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                  {field.spec.label} <span className="text-[var(--brand-color-error-text)]">*</span>
                </label>
                <input
                  id={field.id}
                  type="text"
                  autoComplete={field.autoComplete}
                  required
                  placeholder={field.spec.placeholder}
                  value={form[field.key]}
                  onChange={(e) => setForm((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  className={fieldInputClass}
                />
              </div>
            ))}
          </div>

          <div>
            <label htmlFor="register-pi-lab" className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
              {fieldConfig.piLab.label} <span className="text-[var(--brand-color-error-text)]">*</span>
            </label>
            <input
              id="register-pi-lab"
              type="text"
              required
              placeholder={fieldConfig.piLab.placeholder}
              value={form.piLab}
              onChange={(e) => setForm((prev) => ({ ...prev, piLab: e.target.value }))}
              className={fieldInputClass}
            />
            {fieldConfig.piLab.helperText && (
              <p className={`mt-1 text-xs ${uiSurfaces.mutedText}`}>{fieldConfig.piLab.helperText}</p>
            )}
          </div>

          {optionalHierarchyFields.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {optionalHierarchyFields.map((field) => (
                <div key={field.key}>
                  <label htmlFor={field.id} className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                    {field.spec.label} <span className={`text-xs font-normal ${uiSurfaces.mutedText}`}>（选填）</span>
                  </label>
                  <input
                    id={field.id}
                    type="text"
                    autoComplete={field.autoComplete}
                    placeholder={field.spec.placeholder}
                    value={form[field.key]}
                    onChange={(e) => setForm((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className={fieldInputClass}
                  />
                </div>
              ))}
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={() => setForm((prev) => ({ ...prev, showAffiliatedLab: !prev.showAffiliatedLab }))}
              className={`flex min-h-[44px] items-center gap-1.5 text-[length:var(--type-button)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
            >
              {form.showAffiliatedLab ? <Minus className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{form.showAffiliatedLab ? `收起${fieldConfig.affiliatedLab.label}` : `添加${fieldConfig.affiliatedLab.label}（选填）`}</span>
            </button>
            {form.showAffiliatedLab && (
              <div className="mt-2 rounded-brand border border-dashed border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4">
                <label htmlFor="register-affiliated-lab" className={`block text-[length:var(--type-body)] font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                  {fieldConfig.affiliatedLab.label} <span className={`text-xs font-normal ${uiSurfaces.mutedText}`}>（选填）</span>
                </label>
                {fieldConfig.affiliatedLab.helperText && (
                  <p className={`text-xs mb-2 ${uiSurfaces.mutedText}`}>{fieldConfig.affiliatedLab.helperText}</p>
                )}
                <input
                  id="register-affiliated-lab"
                  type="text"
                  placeholder={fieldConfig.affiliatedLab.placeholder}
                  value={form.affiliatedLab}
                  onChange={(e) => setForm((prev) => ({ ...prev, affiliatedLab: e.target.value }))}
                  className={fieldInputClass}
                />
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                  {isInvited ? (
                    <>身份认证 <span className={`text-xs font-normal ${uiSurfaces.mutedText}`}>（选填）</span></>
                  ) : (
                    <>身份认证 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span></>
                  )}
                </p>
                <p className={`mt-1 text-xs leading-relaxed tabular-nums ${uiSurfaces.mutedText}`}>
                  {isInvited
                    ? `受邀注册可跳过本步；完成身份认证后，您和邀请人将各获得 ${(invitedInfo?.rewardPoints ?? 2000).toLocaleString('zh-CN')} 绿色积分，审完 7 日内自动删除原图。`
                    : '正式科研采购账户须完成一次身份认证；请使用相机拍摄工作证、学生证、教师证或校园卡正面照片，审核完成后 7 日内自动删除原图。'}
                </p>
              </div>
              {kycStatus === 'pending' && (
                <span className={`${uiSurfaces.badgeWarning} shrink-0`}>已提交 · 待审核</span>
              )}
              {kycStatus === 'approved' && (
                <span className={`${uiSurfaces.badgeSuccess} shrink-0`}>已通过</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowKycModal(true)}
              className={`${!isInvited && !kycCompleted ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary} mt-3 min-h-[44px] w-full sm:w-auto px-4 text-xs`}
            >
              {kycStatus === 'pending'
                ? '查看 / 重新提交'
                : kycStatus === 'approved'
                  ? '查看认证状态'
                  : isInvited
                    ? '提前认证（选填）'
                    : '立即完成身份认证'}
            </button>
          </div>

          <LoadingButton
            type="submit"
            loading={loading}
            loadingLabel="正在激活账户"
            disabled={!canSubmit}
            className={`w-full mt-2 ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}
          >
            激活正式账户
          </LoadingButton>
          {!canSubmit && submitBlockReason && (
            <p className={`text-xs text-center mt-1.5 ${uiSurfaces.mutedText}`}>{submitBlockReason}</p>
          )}
        </form>

        <KycVerificationModal
          open={showKycModal}
          triggerContext="register_complete"
          required={!isInvited}
          kycStatus={kycStatus}
          initialDocType={kycDocType}
          previewMode={isPreview}
          onClose={() => setShowKycModal(false)}
          onSubmitted={({ kycStatus: nextStatus, docType }) => {
            setKycStatus(nextStatus);
            setKycDocType(docType);
          }}
        />

        <div className={`mt-5 flex items-center justify-center gap-4 text-xs ${uiSurfaces.mutedText}`}>
          <Link href="/support" className={`hover:underline ${uiSurfaces.textInteractive}`}>帮助与客服</Link>
          <span>·</span>
          <Link href="/privacy" target="_blank" className={`hover:underline ${uiSurfaces.textInteractive}`}>隐私政策</Link>
          <span>·</span>
          <Link href="/terms" target="_blank" className={`hover:underline ${uiSurfaces.textInteractive}`}>网站使用条款</Link>
        </div>
      </div>
    </div>
  );

  if (previewState?.hideChrome) {
    return card;
  }

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex flex-1 items-center justify-center px-4 pt-8 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:py-8 lg:pb-16">
        {card}
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function RegisterCompleteClient({ previewState }: { previewState?: RegisterCompletePreviewState } = {}) {
  return (
    <Suspense fallback={<AccountRecordLoading shape="detail" message="正在加载完善资料表单…" />}>
      <RegisterCompleteForm previewState={previewState} />
    </Suspense>
  );
}
