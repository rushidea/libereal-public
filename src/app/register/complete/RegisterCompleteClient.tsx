'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { signOut, useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  BookOpen,
  Building,
  Check,
  FlaskConical,
  GraduationCap,
  LogOut,
  MessageSquare,
  Minus,
  Phone,
  Plus,
  School,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { getInstitutionLabels, isSchoolInstitutionType } from '@/data/institution-profile';
import { sanitizeAuthCallbackUrl } from '@/lib/auth-callback-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

function RegisterCompleteForm() {
  const router = useRouter();
  const { data: session, status: sessionStatus, update } = useSession();
  const searchParams = useSearchParams();
  const returnPath = sanitizeAuthCallbackUrl(searchParams.get('callbackUrl'), '');

  const [form, setForm] = useState({
    phone: '',
    smsCode: '',
    institutionType: '高校',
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
  const [smsSending, setSmsSending] = useState(false);
  const [smsCountdown, setSmsCountdown] = useState(0);
  const [oauthLinked, setOauthLinked] = useState({ google: false, wechat: false });

  useEffect(() => {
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
          }
        })
        .catch(() => {});
    }
  }, [returnPath, router, session, sessionStatus]);

  useEffect(() => {
    if (smsCountdown <= 0) return;
    const timer = window.setTimeout(() => setSmsCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [smsCountdown]);

  const phoneValid = /^1[3-9]\d{9}$/.test(form.phone.replace(/\D/g, ''));
  const smsCodeValid = /^\d{6}$/.test(form.smsCode.trim());
  const institutionLabels = getInstitutionLabels(form.institutionType);
  const institutionFieldsValid = Boolean(
    form.institutionType.trim()
    && form.institutionName.trim()
    && form.institutionUnit.trim()
    && form.department.trim()
    && form.institutionFacility.trim()
    && form.piLab.trim(),
  );
  const canSubmit = phoneValid && smsCodeValid && institutionFieldsValid;

  const sendSmsCode = async () => {
    setError('');
    if (!phoneValid) {
      setError('请先输入有效的中国大陆手机号');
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
    if (!canSubmit) {
      setError('请完整填写手机号、短信验证码和全部必填机构信息');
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

  const inputClass = `w-full ${uiSurfaces.input} pl-10 pr-3.5 py-2.5 text-sm`;

  if (sessionStatus === 'loading' || sessionStatus === 'unauthenticated') {
    return <div className="min-h-screen libereal-service-page" />;
  }

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex flex-1 items-center justify-center px-4 pt-8 pb-[calc(var(--mobile-bottom-nav-height)+1.5rem)] lg:py-8 lg:pb-16">
        <div className="w-full max-w-lg">
          <div className={`${uiSurfaces.panelStrong} rounded-[var(--brand-border-radius-lg)] p-6 sm:p-8`}>
            {/* 两步进度指示 */}
            <div className="mb-6 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[var(--brand-color-success-text)]">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--brand-color-success-bg)] border border-[var(--brand-color-success-border)]">
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span className="font-medium">1. 验证邮箱并创建账号</span>
              </div>
              <div className="h-px flex-1 bg-[var(--brand-color-border)]" />
              <div className="flex items-center gap-2 text-[var(--brand-color-text-interactive)]">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] tabular-nums font-medium">
                  2
                </span>
                <span className="font-medium">2. 完善手机与机构资料</span>
              </div>
            </div>

            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-4 py-3">
              <div className="min-w-0">
                <p className={`text-xs ${uiSurfaces.mutedText}`}>当前登录账号（待激活正式状态）</p>
                <p className={`truncate text-sm font-medium ${uiSurfaces.titleText}`}>
                  {session?.user?.name ? `${session.user.name} · ` : ''}{session?.user?.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => signOut({ callbackUrl: '/login' })}
                className={`${uiSurfaces.buttonGhost} min-h-[44px] px-3 text-xs flex items-center gap-1.5`}
              >
                <LogOut className="h-3.5 w-3.5" />
                退出登录
              </button>
            </div>

            <div className="mb-6">
              <h1 className={`text-[22px] font-medium leading-[1.2] tracking-[-0.02em] libereal-heading-balance ${uiSurfaces.titleText}`}>
                完善手机与机构资料
              </h1>
              <p className={`mt-1.5 text-sm ${uiSurfaces.mutedText}`}>
                补充手机号验证及所在机构信息后，即可激活正式账户权限（询价、下单及会员价格）。
              </p>
            </div>

            {error && (
              <div className={`mb-5 flex items-center gap-2 rounded-[var(--brand-border-radius)] px-4 py-3 text-sm ${uiSurfaces.statusError} border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)]`}>
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="mb-5 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3 text-xs text-[var(--brand-color-warning-text)] leading-relaxed">
              <p className="font-medium text-sm mb-1">提交后机构资料将锁定</p>
              <p>手机号一年内仅可更改一次；机构层级与 PI 实验室信息提交后不可自行修改，请按实际情况如实填写。</p>
              <p className="mt-1">本站仅面向科研与机构采购人员（不向 18 岁以下未成年人提供服务）；请勿在平台提交患者个人隐私、临床病历、人类遗传资源或涉密研究资料。</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                  <span className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5" /> 手机号 <span className="text-[var(--brand-color-error-text)]">*</span></span>
                </label>
                <div className="relative">
                  <Phone className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${uiSurfaces.mutedText}`} />
                  <input
                    type="tel"
                    required
                    inputMode="tel"
                    placeholder="13800000000"
                    value={form.phone}
                    onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                  <span className="flex items-center gap-1.5"><MessageSquare className="w-3.5 h-3.5" /> 短信验证码 <span className="text-[var(--brand-color-error-text)]">*</span></span>
                </label>
                <div className="flex gap-2">
                  <div className="relative min-w-0 flex-1">
                    <MessageSquare className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${uiSurfaces.mutedText}`} />
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="6 位验证码"
                      value={form.smsCode}
                      onChange={(e) => setForm((prev) => ({ ...prev, smsCode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={sendSmsCode}
                    disabled={smsSending || smsCountdown > 0 || !phoneValid}
                    className={`${uiSurfaces.buttonSecondary} min-h-[44px] flex-shrink-0 px-3 text-sm tabular-nums`}
                  >
                    {smsSending ? '发送中' : smsCountdown > 0 ? `${smsCountdown}s` : '获取验证码'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                    <span className="flex items-center gap-1.5"><School className="w-3.5 h-3.5" /> 机构类型 <span className="text-[var(--brand-color-error-text)]">*</span></span>
                  </label>
                  <input
                    type="text"
                    list="institution-types"
                    required
                    placeholder="高校、医院、科研院所或其他"
                    value={form.institutionType}
                    onChange={(e) => setForm((prev) => ({ ...prev, institutionType: e.target.value }))}
                    className={inputClass}
                  />
                  <datalist id="institution-types">
                    <option value="高校" />
                    <option value="医院" />
                    <option value="科研院所" />
                  </datalist>
                </div>
                <div>
                  <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                    <span className="flex items-center gap-1.5"><School className="w-3.5 h-3.5" /> {institutionLabels.name} <span className="text-[var(--brand-color-error-text)]">*</span></span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={institutionLabels.name === '医院' ? '某某医院' : institutionLabels.name === '科研院所' ? '某某研究院' : '南京医科大学'}
                    value={form.institutionName}
                    onChange={(e) => setForm((prev) => ({ ...prev, institutionName: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                    <span className="flex items-center gap-1.5"><GraduationCap className="w-3.5 h-3.5" /> {institutionLabels.unit} <span className="text-[var(--brand-color-error-text)]">*</span></span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={institutionLabels.unit}
                    value={form.institutionUnit}
                    onChange={(e) => setForm((prev) => ({ ...prev, institutionUnit: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                    <span className="flex items-center gap-1.5"><BookOpen className="w-3.5 h-3.5" /> {institutionLabels.department} <span className="text-[var(--brand-color-error-text)]">*</span></span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={institutionLabels.department}
                    value={form.department}
                    onChange={(e) => setForm((prev) => ({ ...prev, department: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                  <span className="flex items-center gap-1.5"><Building className="w-3.5 h-3.5" /> {institutionLabels.facility} <span className="text-[var(--brand-color-error-text)]">*</span></span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={institutionLabels.facility}
                  value={form.institutionFacility}
                  onChange={(e) => setForm((prev) => ({ ...prev, institutionFacility: e.target.value }))}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                  <span className="flex items-center gap-1.5"><FlaskConical className="w-3.5 h-3.5" /> PI / 导师实验室 <span className="text-[var(--brand-color-error-text)]">*</span></span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="XXX（导师姓名）实验室"
                  value={form.piLab}
                  onChange={(e) => setForm((prev) => ({ ...prev, piLab: e.target.value }))}
                  className={inputClass}
                />
                <p className={`mt-1 text-xs ${uiSurfaces.mutedText}`}>请填写您的导师姓名及其实验室名称，提交后不可修改</p>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, showAffiliatedLab: !prev.showAffiliatedLab }))}
                  className={`flex min-h-[44px] items-center gap-1.5 text-sm font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}
                >
                  {form.showAffiliatedLab ? <Minus className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  <span>{form.showAffiliatedLab ? '收起依托实验室信息' : '添加依托实验室信息（选填）'}</span>
                </button>
                {form.showAffiliatedLab && (
                  <div className="mt-2 rounded-[var(--brand-border-radius)] border border-dashed border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4">
                    <label className={`block text-sm font-medium mb-1.5 ${uiSurfaces.titleText}`}>
                      <span className="flex items-center gap-1.5"><FlaskConical className="w-3.5 h-3.5" /> 依托实验室（选填）</span>
                    </label>
                    <p className={`text-xs mb-2 ${uiSurfaces.mutedText}`}>如果您所在的实验室与导师 PI 实验室不同，请填写您实际所在的实验室名称</p>
                    <input
                      type="text"
                      placeholder="实际所在实验室名称"
                      value={form.affiliatedLab}
                      onChange={(e) => setForm((prev) => ({ ...prev, affiliatedLab: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={loading || !canSubmit}
                className={`${uiSurfaces.buttonPrimary} w-full min-h-[44px] mt-2`}
              >
                {loading ? (
                  <>
                    <span className="animate-spin inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full" />
                    激活中...
                  </>
                ) : '激活正式账户'}
              </button>
            </form>

            <div className={`mt-5 flex items-center justify-center gap-4 text-xs ${uiSurfaces.mutedText}`}>
              <Link href="/support" className={`hover:underline ${uiSurfaces.textInteractive}`}>帮助与客服</Link>
              <span>·</span>
              <Link href="/privacy" target="_blank" className={`hover:underline ${uiSurfaces.textInteractive}`}>隐私政策</Link>
              <span>·</span>
              <Link href="/terms" target="_blank" className={`hover:underline ${uiSurfaces.textInteractive}`}>网站使用条款</Link>
            </div>
          </div>
        </div>
      </main>
      <MobileBottomNav />
    </div>
  );
}

export default function RegisterCompleteClient() {
  return (
    <Suspense fallback={<div className="min-h-screen libereal-service-page" />}>
      <RegisterCompleteForm />
    </Suspense>
  );
}
