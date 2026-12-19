'use client';

import { AccountRecordLoading, useAccountNotice } from '@/components/account/AccountRecordState';
import OtpCodeInput from '@/components/security/OtpCodeInput';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { LoadingButton } from '@/components/ui/LoadingButton';
import Image from 'next/image';
import { useState, useEffect, useLayoutEffect, useRef, type ChangeEvent } from 'react';
import { signIn, useSession } from 'next-auth/react';
import { signInWithWeChat } from '@/lib/wechat-sign-in';
import { User, Mail, Phone, Shield, CheckCircle, Lock, AlertCircle, KeyRound } from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import AccountSidebar from '@/components/account/AccountSidebar';
import { getInstitutionLabels } from '@/data/institution-profile';
import SecurityStepUpDialog, { PasswordInput } from '@/components/security/SecurityStepUpDialog';
import { PASSWORD_MIN_LENGTH, PASSWORD_TOO_SHORT_MESSAGE } from '@/lib/password-policy';
import {
  CUSTOMER_IDENTITY_OPTIONS,
  customerCanChooseIdentity,
  isCustomerIdentityOption,
} from '@/lib/identity-options';

type ProfileState = {
  name: string;
  email: string;
  tel: string;
  company: string;
  institutionType: string;
  institutionName: string;
  institutionUnit: string;
  department: string;
  institutionFacility: string;
  identity: string;
  advisorName: string;
  advisorPhone: string;
  school: string;
  college: string;
  major: string;
  building: string;
  piLab: string;
  affiliatedLab: string;
  wechatNickname: string;
  avatar: string;
  displayAvatarUrl: string;
  googleLinked: boolean;
  wechatLinked: boolean;
  hasPassword: boolean;
  placeholderEmail: boolean;
  emailVerified: boolean;
  linkedProviders: string[];
  phoneVerified: boolean;
  phoneLastChangedAt: string | null;
};

const emptyProfile: ProfileState = {
  name: '',
  email: '',
  tel: '',
  company: '',
  institutionType: '',
  institutionName: '',
  institutionUnit: '',
  department: '',
  institutionFacility: '',
  identity: '',
  advisorName: '',
  advisorPhone: '',
  school: '',
  college: '',
  major: '',
  building: '',
  piLab: '',
  affiliatedLab: '',
  wechatNickname: '',
  avatar: '',
  displayAvatarUrl: '',
  googleLinked: false,
  wechatLinked: false,
  hasPassword: false,
  placeholderEmail: false,
  emailVerified: false,
  linkedProviders: [],
  phoneVerified: false,
  phoneLastChangedAt: null,
};

export default function AccountSettingsPage() {
  const { data: session, status } = useSession();
  if (status === 'loading') return <AccountRecordLoading shape="detail" message="正在读取账户设置…" />;
  return <AccountSettings key={JSON.stringify([status, session?.user?.id, session?.user?.sessionId, session?.user?.role])} />;
}

function AccountSettings() {
  const activeViewer = useRef(false);
  const { showNotice, clearNotice, notice } = useAccountNotice();

  useLayoutEffect(() => {
    activeViewer.current = true;
    return () => { activeViewer.current = false; };
  }, []);

  const [profile, setProfile] = useState<ProfileState>(emptyProfile);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [googleLinkStatus, setGoogleLinkStatus] = useState<'success' | 'conflict' | ''>('');
  const [wechatLinkStatus, setWechatLinkStatus] = useState<'success' | 'conflict' | ''>('');
  const [linkingProvider, setLinkingProvider] = useState<'google' | 'wechat' | null>(null);
  const [originalPhone, setOriginalPhone] = useState('');
  const [phoneSmsCode, setPhoneSmsCode] = useState('');
  const [phoneSmsSending, setPhoneSmsSending] = useState(false);
  const [phoneSmsCountdown, setPhoneSmsCountdown] = useState(0);

  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);

  const [credentialForm, setCredentialForm] = useState({ email: '', emailCode: '', password: '', confirmPassword: '' });
  const [credentialMsg, setCredentialMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [credentialSaving, setCredentialSaving] = useState(false);
  const [credentialEmailSending, setCredentialEmailSending] = useState(false);
  const [credentialEmailCountdown, setCredentialEmailCountdown] = useState(0);
  const [currentEmailCode, setCurrentEmailCode] = useState('');
  const [currentEmailMsg, setCurrentEmailMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [currentEmailSending, setCurrentEmailSending] = useState(false);
  const [currentEmailConfirming, setCurrentEmailConfirming] = useState(false);
  const [currentEmailCountdown, setCurrentEmailCountdown] = useState(0);
  const [profileVersion, setProfileVersion] = useState(0);
  const [stepUpRequest, setStepUpRequest] = useState<{
    action: 'password_change' | 'password_setup';
    profileVersion: number;
    form: object;
  } | null>(null);
  const currentStepUp = stepUpRequest?.profileVersion === profileVersion
    && stepUpRequest.form === (stepUpRequest.action === 'password_setup' ? credentialForm : passwordForm)
    ? stepUpRequest
    : null;
  const activeStepUp = useRef<typeof currentStepUp>(null);

  useLayoutEffect(() => {
    activeStepUp.current = currentStepUp;
    return () => { activeStepUp.current = null; };
  }, [currentStepUp]);

  function dismissStepUp() {
    activeStepUp.current = null;
    setStepUpRequest(null);
  }
  const [savedIdentity, setSavedIdentity] = useState('');
  const [identityChoice, setIdentityChoice] = useState('');
  const [identityLoaded, setIdentityLoaded] = useState(false);
  const institutionLabels = getInstitutionLabels(profile.institutionType);
  const identityEditable = identityLoaded && customerCanChooseIdentity(savedIdentity);

  const loadProfile = () => {
    if (!activeViewer.current) return;
    fetch('/api/profile').then(r => r.json()).then(data => {
      if (activeViewer.current && data.profile) {
        setProfileVersion(version => version + 1);
        setProfile({
          name: data.profile.name || '',
          email: data.profile.email || '',
          tel: data.profile.phone || '',
          company: data.profile.institution || '',
          institutionType: data.profile.institutionType || '',
          institutionName: data.profile.institutionName || data.profile.school || data.profile.institution || '',
          institutionUnit: data.profile.institutionUnit || data.profile.college || '',
          department: data.profile.department || data.profile.major || '',
          institutionFacility: data.profile.institutionFacility || data.profile.building || '',
          identity: data.profile.identity || '',
          advisorName: data.profile.advisorName || '',
          advisorPhone: data.profile.advisorPhone || '',
          school: data.profile.school || '',
          college: data.profile.college || '',
          major: data.profile.major || '',
          building: data.profile.building || '',
          piLab: data.profile.piLab || '',
          affiliatedLab: data.profile.affiliatedLab || '',
          wechatNickname: data.profile.wechatNickname || data.profile.name || '',
          avatar: data.profile.avatar || '',
          displayAvatarUrl: data.profile.displayAvatarUrl || '',
          googleLinked: !!data.profile.googleLinked,
          wechatLinked: !!data.profile.wechatLinked,
          hasPassword: !!data.profile.hasPassword,
          placeholderEmail: !!data.profile.placeholderEmail,
          emailVerified: !!data.profile.emailVerified,
          linkedProviders: data.profile.linkedProviders || [],
          phoneVerified: !!data.profile.phoneVerified,
          phoneLastChangedAt: data.profile.phoneLastChangedAt || null,
        });
        setOriginalPhone(data.profile.phone || '');
        setSavedIdentity(data.profile.identity || '');
        setIdentityChoice('');
        setIdentityLoaded(true);
      }
    });
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const googleStatus = params.get('oauthLink');
    const wechatStatus = params.get('wechatLink');
    if (googleStatus === 'success' || googleStatus === 'conflict') {
      setGoogleLinkStatus(googleStatus);
    }
    if (wechatStatus === 'success' || wechatStatus === 'conflict') {
      setWechatLinkStatus(wechatStatus);
    }

    loadProfile();
  }, []);

  useEffect(() => {
    if (phoneSmsCountdown <= 0) return;
    const timer = window.setTimeout(() => setPhoneSmsCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [phoneSmsCountdown]);

  useEffect(() => {
    if (credentialEmailCountdown <= 0) return;
    const timer = window.setTimeout(() => setCredentialEmailCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [credentialEmailCountdown]);

  useEffect(() => {
    if (currentEmailCountdown <= 0) return;
    const timer = window.setTimeout(() => setCurrentEmailCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [currentEmailCountdown]);

  const phoneChanged = profile.tel.trim() !== originalPhone;
  const showPhoneVerification = phoneChanged || Boolean(originalPhone && !profile.phoneVerified);
  const currentAvatar = profile.displayAvatarUrl || profile.avatar;
  const canChangePhoneByDate =
    !profile.phoneLastChangedAt ||
    Date.now() - new Date(profile.phoneLastChangedAt).getTime() >= 365 * 24 * 60 * 60 * 1000;

  const handleSendPhoneSms = async () => {
    clearNotice();
    setPhoneSmsSending(true);
    try {
      const res = await fetch('/api/auth/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: profile.tel, purpose: 'phone-change' }),
      });
      const data = await res.json();
      if (!activeViewer.current) return;
      if (!res.ok) {
        showNotice(data.error || '验证码发送失败');
        return;
      }
      setPhoneSmsCountdown(60);
    } catch {
      if (activeViewer.current) showNotice('验证码发送失败');
    } finally {
      setPhoneSmsSending(false);
    }
  };

  const handleLinkProvider = async (provider: 'google' | 'wechat') => {
    clearNotice();
    setLinkingProvider(provider);
    try {
      const res = await fetch('/api/account/link-provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      const data = await res.json();
      if (!activeViewer.current) return;
      if (!res.ok) {
        showNotice(data.error || '绑定失败');
        return;
      }
      if (provider === 'wechat') {
        await signInWithWeChat(data.callbackUrl);
      } else {
        await signIn(provider, { callbackUrl: data.callbackUrl });
      }
    } catch {
      if (activeViewer.current) showNotice('绑定启动失败，请重试');
    } finally {
      setLinkingProvider(null);
    }
  };

  const handleSave = async () => {
    clearNotice();
    setSaving(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: profile.name,
            phone: profile.tel,
            smsCode: showPhoneVerification && phoneSmsCode ? phoneSmsCode : undefined,
            wechatNickname: profile.wechatNickname,
            displayAvatarUrl: profile.displayAvatarUrl,
          }),
      });
      if (!activeViewer.current) return;
      if (!res.ok) {
        const data = await res.json();
        if (activeViewer.current) showNotice(data.error || '保存失败');
      } else if (identityEditable && identityChoice) {
        const identityRes = await fetch('/api/profile/identity', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identity: identityChoice }),
        });
        if (!activeViewer.current) return;
        if (!identityRes.ok) {
          const data = await identityRes.json().catch(() => ({}));
          const reason = (data as { error?: string }).error || '身份保存失败';
          if (activeViewer.current) showNotice(`其他资料已经保存，但身份没有保存：${reason}`);
          loadProfile();
        } else {
          setOriginalPhone(profile.tel.trim());
          setPhoneSmsCode('');
          setSaved(true);
          setTimeout(() => setSaved(false), 3000);
          loadProfile();
        }
      } else {
        setOriginalPhone(profile.tel.trim());
        setPhoneSmsCode('');
        setSaved(true);
        setTimeout(() => setSaved(false), 3000);
        loadProfile();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarChange = (event: ChangeEvent<HTMLInputElement>) => {
    clearNotice();
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showNotice('请选择图片文件');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showNotice('头像图片不能超过 2 MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProfile(current => ({ ...current, displayAvatarUrl: reader.result as string }));
      }
    };
    reader.onerror = () => { if (activeViewer.current) showNotice('头像读取失败，请重新选择'); };
    reader.readAsDataURL(file);
  };

  const handleSetPassword = async (stepUpToken?: string) => {
    if (credentialForm.password !== credentialForm.confirmPassword) {
      setCredentialMsg({ type: 'error', text: '两次输入的密码不一致' });
      return;
    }
    if (credentialForm.password.length < PASSWORD_MIN_LENGTH) {
      setCredentialMsg({ type: 'error', text: PASSWORD_TOO_SHORT_MESSAGE });
      return;
    }
    if (profile.placeholderEmail && !credentialForm.email) {
      setCredentialMsg({ type: 'error', text: '请填写邮箱' });
      return;
    }
    if (profile.placeholderEmail && !/^\d{6}$/.test(credentialForm.emailCode.trim())) {
      setCredentialMsg({ type: 'error', text: '请先完成新邮箱验证' });
      return;
    }
    if (!stepUpToken) {
      setStepUpRequest({ action: 'password_setup', profileVersion, form: credentialForm });
      return;
    }

    setCredentialSaving(true);
    setCredentialMsg(null);
    try {
      const res = await fetch('/api/account/set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: profile.placeholderEmail ? credentialForm.email : undefined,
          emailCode: profile.placeholderEmail ? credentialForm.emailCode : undefined,
          password: credentialForm.password,
          confirmPassword: credentialForm.confirmPassword,
          stepUpToken,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setCredentialMsg({ type: 'success', text: data.message || '邮箱与密码设置成功' });
        setCredentialForm({ email: '', emailCode: '', password: '', confirmPassword: '' });
        loadProfile();
      } else {
        setCredentialMsg({ type: 'error', text: data.error || '设置失败' });
      }
    } catch {
      setCredentialMsg({ type: 'error', text: '网络错误' });
    } finally {
      setCredentialSaving(false);
    }
  };

  const handleSendCredentialEmail = async () => {
    setCredentialMsg(null);
    if (!credentialForm.email.trim()) {
      setCredentialMsg({ type: 'error', text: '请先填写邮箱' });
      return;
    }
    setCredentialEmailSending(true);
    try {
      const res = await fetch('/api/account/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: credentialForm.email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCredentialMsg({ type: 'error', text: data.error || '邮箱验证码发送失败，请稍后重试' });
        return;
      }
      setCredentialEmailCountdown(60);
      setCredentialMsg({ type: 'success', text: '验证码已发送到新邮箱，验证通过后才会生效' });
    } catch {
      setCredentialMsg({ type: 'error', text: '邮箱验证码发送失败，请稍后重试' });
    } finally {
      setCredentialEmailSending(false);
    }
  };

  const handleSendCurrentEmailCode = async () => {
    setCurrentEmailMsg(null);
    setCurrentEmailSending(true);
    try {
      const res = await fetch('/api/account/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setCurrentEmailMsg({ type: 'error', text: data.error || '邮箱验证码发送失败，请稍后重试' });
        return;
      }
      setCurrentEmailCountdown(60);
      setCurrentEmailMsg({ type: 'success', text: '验证码已发送到当前邮箱' });
    } catch {
      setCurrentEmailMsg({ type: 'error', text: '邮箱验证码发送失败，请稍后重试' });
    } finally {
      setCurrentEmailSending(false);
    }
  };

  const handleConfirmCurrentEmail = async () => {
    if (!/^\d{6}$/.test(currentEmailCode.trim())) {
      setCurrentEmailMsg({ type: 'error', text: '请先完成邮箱验证' });
      return;
    }
    setCurrentEmailConfirming(true);
    setCurrentEmailMsg(null);
    try {
      const res = await fetch('/api/account/email/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailCode: currentEmailCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCurrentEmailMsg({ type: 'error', text: data.error || '邮箱验证失败' });
        return;
      }
      setCurrentEmailCode('');
      setCurrentEmailMsg({ type: 'success', text: data.message || '邮箱验证成功' });
      loadProfile();
    } catch {
      setCurrentEmailMsg({ type: 'error', text: '网络错误' });
    } finally {
      setCurrentEmailConfirming(false);
    }
  };

  const handlePasswordChange = async (stepUpToken?: string) => {
    if (!passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) {
      setPasswordMsg({ type: 'error', text: '请填写所有密码字段' });
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordMsg({ type: 'error', text: '两次输入的新密码不一致' });
      return;
    }
    if (passwordForm.newPassword.length < PASSWORD_MIN_LENGTH) {
      setPasswordMsg({ type: 'error', text: PASSWORD_TOO_SHORT_MESSAGE });
      return;
    }
    if (!stepUpToken) {
      setStepUpRequest({ action: 'password_change', profileVersion, form: passwordForm });
      return;
    }
    setPasswordSaving(true);
    setPasswordMsg(null);
    try {
      const res = await fetch('/api/profile/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
          stepUpToken,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setPasswordMsg({ type: 'success', text: '密码修改成功' });
        setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        setPasswordMsg({ type: 'error', text: data.error || '修改失败' });
      }
    } catch {
      setPasswordMsg({ type: 'error', text: '网络错误' });
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <div className="flex-1">
        <div className="max-w-6xl mx-auto px-4">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '我的账户', href: '/account' },
            { label: '账户设置' }
          ]} />

          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <AccountSidebar activeKey="settings" />
            <div className="min-w-0 max-w-4xl flex-1">
          {notice && <div className="mb-4">{notice}</div>}
          <div className="mb-4 libereal-panel rounded-brand-lg p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Shield className="text-[var(--brand-color-text-interactive)]" size={22} />
                <div>
                  <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">账户设置</h1>
                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">修改您的个人信息</p>
                </div>
              </div>
            </div>
          </div>

          <div className="libereal-panel rounded-brand-lg p-4 mb-6">
            <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] mb-4 libereal-heading-balance">基本信息</h2>
            {googleLinkStatus === 'success' && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-success-text)]">
                <CheckCircle className="h-4 w-4 flex-shrink-0" />
                <span>Google 账号已绑定。</span>
              </div>
            )}
            {googleLinkStatus === 'conflict' && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                <span>该 Google 账号已绑定其他账户，或邮箱已被占用。</span>
              </div>
            )}
            {wechatLinkStatus === 'success' && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-success-text)]">
                <CheckCircle className="h-4 w-4 flex-shrink-0" />
                <span>微信账号已绑定。</span>
              </div>
            )}
            {wechatLinkStatus === 'conflict' && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                <span>该微信账号已绑定其他账户。</span>
              </div>
            )}
            <div className="space-y-4">
              <div>
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">姓名</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--brand-color-text-secondary)]" />
                  <input
                    value={profile.name}
                    onChange={e => setProfile(profile => ({...profile, name: e.target.value }))}
                    className="w-full pl-10 pr-4 py-2.5 border rounded-xl text-[var(--brand-color-text)] min-h-[44px] libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] text-[length:var(--type-body)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">邮箱</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--brand-color-text-secondary)]" />
                  <input
                    value={profile.email}
                    disabled
                    className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full pl-10 pr-4 rounded-xl text-[length:var(--type-body)]"
                  />
                </div>
                {!profile.placeholderEmail && !profile.emailVerified && (
                  <div className="mt-2 rounded-xl border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3">
                    <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text)]">邮箱尚未验证。验证通过前，不能查看或确认使用该邮箱提交的询价和报价。</p>
                    <div className="mt-2 flex gap-2">
                      <label className="sr-only" htmlFor="settings-current-email-code">当前邮箱验证码</label>
                      <OtpCodeInput id="settings-current-email-code" value={currentEmailCode} onChange={setCurrentEmailCode} maxLength={6} pattern={null} className="min-w-0 flex-1 tabular-nums" />
                      <LoadingButton onClick={() => void handleSendCurrentEmailCode()} loading={currentEmailSending} loadingLabel="正在发送验证码" disabled={currentEmailCountdown > 0} className={`shrink-0 tabular-nums ${uiSurfaces.buttonSecondary}`}>{currentEmailCountdown > 0 ? `${currentEmailCountdown}s` : '获取验证码'}</LoadingButton>
                    </div>
                    {currentEmailMsg && (
                      <p role={currentEmailMsg.type === 'error' ? 'alert' : 'status'} className={`mt-2 text-[length:var(--type-meta)] ${currentEmailMsg.type === 'success' ? 'text-[var(--brand-color-success-text)]' : 'text-[var(--brand-color-error-text)] dark:text-red-200'}`}>{currentEmailMsg.text}</p>
                    )}
                    <LoadingButton onClick={() => void handleConfirmCurrentEmail()} loading={currentEmailConfirming} loadingLabel="正在验证邮箱" disabled={currentEmailCode.length !== 6} className={`mt-2 w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>验证邮箱</LoadingButton>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                  <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                  手机 <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（1年只可改1次）</span>
                </label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--brand-color-text-secondary)]" />
                  <input
                    value={profile.tel}
                    onChange={e => {
                      setPhoneSmsCode('');
                      setProfile(profile => ({ ...profile, tel: e.target.value }));
                    }}
                    className="w-full pl-10 pr-4 py-2.5 border rounded-xl text-[var(--brand-color-text)] min-h-[44px] libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] text-[length:var(--type-body)]"
                  />
                </div>
                <p className="mt-1.5 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">
                  {profile.phoneVerified ? '手机号已验证。' : '手机号尚未验证。'}手机号一年内只能更改一次。
                </p>
                {showPhoneVerification && (
                  <div className="mt-2 rounded-xl border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3">
                    {phoneChanged && !canChangePhoneByDate ? (
                      <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text)]">当前账号一年内已更改过手机号，暂不能再次更改。</p>
                    ) : (
                      <div className="flex gap-2">
                        <div className="relative min-w-0 flex-1">
                          <label className="sr-only" htmlFor="settings-phone-code">{phoneChanged ? '新手机号验证码' : '当前手机号验证码'}</label>
                      <OtpCodeInput id="settings-phone-code" value={phoneSmsCode} onChange={setPhoneSmsCode} maxLength={6} pattern={null} className="min-w-0 flex-1 tabular-nums" />
                        </div>
                        <LoadingButton aria-label="获取手机号验证码" onClick={handleSendPhoneSms} loading={phoneSmsSending} loadingLabel="正在发送验证码" disabled={phoneSmsCountdown > 0} className={`shrink-0 tabular-nums ${uiSurfaces.buttonSecondary}`}>{phoneSmsCountdown > 0 ? `${phoneSmsCountdown}s` : '获取验证码'}</LoadingButton>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-4 py-3 mb-4">
                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text)]">
                  <span className="font-medium">机构层级、实验室和导师信息注册后锁定。</span>
                  身份未设置或不在客户可选列表时，可以在此选择一次，选定后锁定。如需修改请联系客服。
                  手机号一年内可修改一次。
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                    <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                    {institutionLabels.name} <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>
                  </label>
                  <input value={profile.institutionName} disabled className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
                </div>
                <div>
                  <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                    <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                    {institutionLabels.unit} <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>
                  </label>
                  <input value={profile.institutionUnit} disabled className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
                </div>
                <div>
                  <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                    <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                    {institutionLabels.department} <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>
                  </label>
                  <input value={profile.department} disabled className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
                </div>
                <div>
                  <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                    <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                    {institutionLabels.facility} <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>
                  </label>
                  <input value={profile.institutionFacility} disabled className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
                </div>
              </div>
              <div className="mt-2">
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                  <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                  PI / 导师实验室 <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>
                </label>
                <input value={profile.piLab} disabled className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
              </div>
              {profile.affiliatedLab && (
                <div className="mt-2">
                  <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                    <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                    依托实验室 <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>
                  </label>
                  <input value={profile.affiliatedLab} disabled className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
                </div>
              )}
              <div className="mt-4">
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                  {identityEditable ? null : <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />}
                  身份 {identityEditable ? null : <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>}
                </label>
                {identityEditable ? (
                  <>
                    <select
                      value={isCustomerIdentityOption(identityChoice) ? identityChoice : ''}
                      onChange={(event) => setIdentityChoice(event.target.value)}
                      className="w-full px-4 py-2.5 border rounded-xl text-[var(--brand-color-text)] min-h-[44px] libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] text-[length:var(--type-body)]"
                    >
                      <option value="">请选择身份</option>
                      {CUSTOMER_IDENTITY_OPTIONS.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                    {savedIdentity ? (
                      <p className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">当前身份：{savedIdentity}。选定并保存后不可自行修改。</p>
                    ) : (
                      <p className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">只能选择一次，保存后不可自行修改。</p>
                    )}
                  </>
                ) : (
                  <input value={profile.identity} disabled placeholder="如：教授、研究员、学生" className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
                )}
              </div>
              <div className="mt-2">
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                  <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                  导师姓名 <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>
                </label>
                <input value={profile.advisorName} disabled className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
              </div>
              <div className="mt-2">
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">
                  <Lock size={12} className="inline mr-1 text-[var(--brand-color-text)]" />
                  导师电话 <span className="text-[var(--brand-color-text)] text-[length:var(--type-meta)]">（锁定）</span>
                </label>
                <input value={profile.advisorPhone} disabled className="libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] min-h-[44px] w-full rounded-xl pr-3 text-[length:var(--type-body)]" />
              </div>
            </div>
            <button
              onClick={handleSave}
              disabled={saving}
              className="mt-6 w-full flex items-center justify-center gap-2 py-2.5 bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] rounded-xl font-medium hover:bg-[var(--brand-color-primary-active)]! disabled:opacity-50 transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)] min-w-[44px]"
            >
              {saving ? '保存中...' : saved ? <><CheckCircle size={16} /> 已保存</> : '保存修改'}
            </button>
          </div>

          <div className="libereal-panel rounded-brand-lg p-4 mb-6">
            <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] mb-4 libereal-heading-balance">登录方式</h2>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--brand-color-bg-container)] border border-[var(--surface-border)]">
                    <Mail className="h-4 w-4 text-[var(--brand-color-text-secondary)]" />
                  </span>
                  <div>
                    <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">邮箱密码</p>
                    <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{profile.hasPassword ? '已设置，可使用邮箱密码登录' : '未设置独立密码'}</p>
                  </div>
                </div>
                <span className={`text-[length:var(--type-meta)] font-medium ${profile.hasPassword ? 'text-[var(--brand-color-success-text)]' : 'text-[var(--brand-color-text-secondary)]'}`}>
                  {profile.hasPassword ? '已启用' : '未启用'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--brand-color-bg-container)] border border-[var(--surface-border)]">
                    <svg className="h-4 w-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                    </svg>
                  </span>
                  <div>
                    <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">Google 登录</p>
                    <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{profile.googleLinked ? '已绑定，可使用 Google 登录' : '绑定后可使用 Google 登录'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleLinkProvider('google')}
                  aria-label={profile.googleLinked ? 'Google已绑定' : '绑定Google'}
                  disabled={profile.googleLinked || linkingProvider === 'google'}
                  className="rounded-lg bg-[var(--brand-color-primary)] px-4 py-2 font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-active)]! disabled:cursor-not-allowed disabled:opacity-60 min-h-[44px] text-[length:var(--type-button)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] min-w-[44px]"
                >
                  {profile.googleLinked ? '已绑定' : linkingProvider === 'google' ? '跳转中...' : '绑定'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-3">
                <div className="flex items-center gap-3">
                  <Image src="/images/wechat-logo.svg" alt="" width={28} height={28} className="h-9 w-9" />
                  <div>
                    <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">微信登录</p>
                    <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{profile.wechatLinked ? '已绑定，可使用微信授权登录' : '绑定后可使用微信授权登录'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleLinkProvider('wechat')}
                  aria-label={profile.wechatLinked ? '微信已绑定' : '绑定微信'}
                  disabled={profile.wechatLinked || linkingProvider === 'wechat'}
                  className="rounded-lg bg-[var(--brand-color-primary)] px-4 py-2 font-medium text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-active)]! disabled:cursor-not-allowed disabled:opacity-60 min-h-[44px] text-[length:var(--type-button)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] min-w-[44px]"
                >
                  {profile.wechatLinked ? '已绑定' : linkingProvider === 'wechat' ? '跳转中...' : '绑定'}
                </button>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--brand-color-primary-border)] bg-[var(--surface-muted)] px-4 py-3">
              <div>
                <p className="text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">双因素认证</p>
                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">使用验证器为账户增加额外保护。</p>
              </div>
              <a href="/account/security" className="inline-flex min-h-[44px] items-center rounded-lg border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-bg-container)] px-3 py-2 font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-color-focus-ring-readable)] focus:ring-offset-2 focus:ring-offset-[var(--brand-color-bg-container)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)]">
                管理账户安全
              </a>
            </div>
          </div>

          <div className="libereal-panel rounded-brand-lg p-4 mb-6">
            <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] mb-2 libereal-heading-balance">个人展示信息</h2>
            <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-4">仅用于您本人账户内展示昵称与头像；提交公开的科研经验或配方经管理员审核后仅以匿名形式发布，不会对外展示您的姓名、微信昵称或头像。</p>
            <div className="space-y-4">
              <div>
                <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">微信昵称</label>
                <input
                  value={profile.wechatNickname}
                  onChange={e => setProfile(profile => ({...profile, wechatNickname: e.target.value }))}
                  placeholder="您希望显示的昵称"
                  className="w-full px-4 py-2.5 border rounded-xl text-[var(--brand-color-text)] min-h-[44px] libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] text-[length:var(--type-body)]"
                />
              </div>
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--surface-border)] bg-[var(--surface-muted)]">
                  {currentAvatar ? (
                    <Image
                      src={currentAvatar}
                      alt="当前头像"
                      width={64}
                      height={64}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <User className="h-7 w-7 text-[var(--brand-color-text-secondary)]" />
                  )}
                </div>
                <div>
                  <label className="inline-flex cursor-pointer items-center rounded-lg border border-[var(--brand-color-primary-border)] bg-[var(--surface-muted)] px-3 py-2 font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] min-h-[44px] text-[length:var(--type-button)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]">
                    本地更换头像
                    <input type="file" accept="image/*" onChange={handleAvatarChange} className="sr-only min-h-[44px]" />
                  </label>
                  <p className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">支持 JPG、PNG、WebP，最大 2 MB</p>
                </div>
              </div>
            </div>
            <button
              onClick={handleSave}
              disabled={saving}
              className="mt-6 w-full flex items-center justify-center gap-2 py-2.5 bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] rounded-xl font-medium hover:bg-[var(--brand-color-primary-active)]! disabled:opacity-50 transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)] min-w-[44px]"
            >
              {saving ? '保存中...' : saved ? <><CheckCircle size={16} /> 已保存</> : '保存个人展示信息'}
            </button>
          </div>

          {!profile.hasPassword && (
            <div className="libereal-panel rounded-brand-lg p-4 mb-6">
              <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] mb-2 flex items-center gap-2 libereal-heading-balance">
                <KeyRound size={16} className="text-[var(--brand-color-text-secondary)]" />
                设置邮箱与密码
              </h2>
              <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-4">
                {profile.placeholderEmail
                  ? '您当前使用第三方登录。请先验证真实邮箱，验证通过后邮箱才会生效，然后即可使用邮箱密码登录。'
                  : '设置独立密码后，除第三方登录外也可使用邮箱密码登录。'}
              </p>
              <div className="space-y-4">
                {profile.placeholderEmail && (
                  <div>
                    <label className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">邮箱</label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--brand-color-text-secondary)]" />
                      <input
                        type="email"
                        value={credentialForm.email}
                        onChange={e => setCredentialForm(form => ({ ...form, email: e.target.value }))}
                        placeholder="you@institution.edu.cn"
                        className="w-full pl-10 pr-4 py-2.5 border rounded-xl text-[var(--brand-color-text)] min-h-[44px] libereal-input placeholder:text-[var(--brand-color-text-placeholder-readable)] text-[length:var(--type-body)]"
                      />
                    </div>
                    <div className="mt-2 flex gap-2">
                      <label className="sr-only" htmlFor="settings-new-email-code">新邮箱验证码</label>
                      <OtpCodeInput id="settings-new-email-code" value={credentialForm.emailCode} onChange={(code) => setCredentialForm(form => ({ ...form, emailCode: code }))} maxLength={6} pattern={null} className="min-w-0 flex-1 tabular-nums" />
                      <LoadingButton onClick={() => void handleSendCredentialEmail()} loading={credentialEmailSending} loadingLabel="正在发送验证码" disabled={credentialEmailCountdown > 0 || !credentialForm.email} className={`shrink-0 tabular-nums ${uiSurfaces.buttonSecondary}`}>{credentialEmailCountdown > 0 ? `${credentialEmailCountdown}s` : '获取验证码'}</LoadingButton>
                    </div>
                    <p className="mt-1.5 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">验证码会发到新邮箱。验证通过前，邮箱不会更改。</p>
                  </div>
                )}
                <div>
                  <label htmlFor="settings-setup-password" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">新密码</label>
                  <PasswordInput id="settings-setup-password" label="新密码" autoComplete="new-password" value={credentialForm.password}
                      onChange={e => setCredentialForm(form => ({ ...form, password: e.target.value }))} />
                </div>
                <div>
                  <label htmlFor="settings-setup-confirm" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">确认密码</label>
                  <PasswordInput id="settings-setup-confirm" label="确认密码" autoComplete="new-password" value={credentialForm.confirmPassword}
                    onChange={e => setCredentialForm(form => ({ ...form, confirmPassword: e.target.value }))} />
                </div>
                <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">保存前需要再次确认身份。可使用验证器应用、手机短信或邮箱验证码。</p>
              </div>
              {credentialMsg && (
                <p role={credentialMsg.type === 'error' ? 'alert' : 'status'} className={`mt-3 text-[length:var(--type-body)] ${credentialMsg.type === 'success' ? 'text-[var(--brand-color-success-text)]' : 'text-[var(--brand-color-error-text)] dark:text-red-200'}`}>
                  {credentialMsg.text}
                </p>
              )}
              <LoadingButton onClick={() => void handleSetPassword()} loading={credentialSaving} loadingLabel="正在设置密码" disabled={!credentialForm.password || !credentialForm.confirmPassword || (profile.placeholderEmail && (!credentialForm.email || credentialForm.emailCode.length !== 6))} className={`mt-6 w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>设置邮箱与密码</LoadingButton>
            </div>
          )}

          {profile.hasPassword && (
          <div className="libereal-panel rounded-brand-lg p-4">
            <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] mb-4 flex items-center gap-2 libereal-heading-balance">
              <Lock size={16} className="text-[var(--brand-color-text-secondary)]" />
              修改密码
            </h2>
            <div className="space-y-4">
              <div>
                <label htmlFor="settings-current-password" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">当前密码</label>
                <PasswordInput id="settings-current-password" label="当前密码" autoComplete="current-password" value={passwordForm.currentPassword}
                    onChange={e => setPasswordForm(passwordForm => ({...passwordForm, currentPassword: e.target.value }))} />
              </div>
              <div>
                <label htmlFor="settings-new-password" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">新密码</label>
                <PasswordInput id="settings-new-password" label="新密码" autoComplete="new-password" value={passwordForm.newPassword}
                    onChange={e => setPasswordForm(passwordForm => ({...passwordForm, newPassword: e.target.value }))} />
              </div>
              <div>
                <label htmlFor="settings-confirm-password" className="block text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)] mb-1">确认新密码</label>
                <PasswordInput id="settings-confirm-password" label="确认新密码" autoComplete="new-password" value={passwordForm.confirmPassword}
                  onChange={e => setPasswordForm(passwordForm => ({...passwordForm, confirmPassword: e.target.value }))} />
              </div>
              <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">保存前需要再次确认身份。可使用验证器应用、手机短信或邮箱验证码。</p>
            </div>
            {passwordMsg && (
              <p role={passwordMsg.type === 'error' ? 'alert' : 'status'} className={`mt-3 text-[length:var(--type-body)] ${passwordMsg.type === 'success' ? 'text-[var(--brand-color-success-text)]' : 'text-[var(--brand-color-error-text)] dark:text-red-200'}`}>
                {passwordMsg.text}
              </p>
            )}
              <LoadingButton onClick={() => void handlePasswordChange()} loading={passwordSaving} loadingLabel="正在修改密码" className={`mt-6 w-full ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>修改密码</LoadingButton>
          </div>
          )}

          <div className="libereal-panel rounded-brand-lg p-4 mt-6">
            <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] mb-2 flex items-center gap-2 libereal-heading-balance">
              <Mail size={16} className="text-[var(--brand-color-text-secondary)]" />
              账号注销与个人信息删除
            </h2>
            <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] leading-relaxed mb-4">
              在无未完成订单及未结清对公账款的前提下，您可发邮件至{' '}
              <span className="font-medium text-[var(--brand-color-text)]">legal@libereal.cn</span>{' '}
              申请注销账号并删除或匿名化处理您的账户个人资料；我们将在核验身份后 15 个工作日内完成处理。依据《电子商务法》及国家财税规定，已成交订单、合同快照及发票档案需自交易完成之日起依法保存不少于 3 年，到期后统一删除或彻底匿名化。
            </p>
            <a
              href="mailto:legal@libereal.cn?subject=%E8%B4%A6%E5%8F%B7%E6%B3%A8%E9%94%80%E4%B8%8E%E4%B8%AA%E4%BA%BA%E4%BF%A1%E6%81%AF%E5%88%A0%E9%99%A4%E7%94%B3%E8%AF%B7"
              className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-brand px-4 py-2 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
            >
              发送账号注销 / 删除申请邮件（legal@libereal.cn）
            </a>
          </div>
            </div>
          </div>
        </div>
      </div>

      <SiteFooter />
      <MobileBottomNav />
      <SecurityStepUpDialog
        open={currentStepUp !== null}
        action={currentStepUp?.action ?? 'password_change'}
        title={currentStepUp?.action === 'password_setup' ? '验证后设置密码' : '验证后修改密码'}
        description="修改密码前，需要再次确认身份。可使用验证器应用、手机短信或邮箱验证码。"
        onCancel={dismissStepUp}
        onVerified={(grantToken) => {
          if (!activeViewer.current || !currentStepUp || activeStepUp.current !== currentStepUp) return;
          dismissStepUp();
          if (currentStepUp.action === 'password_setup') void handleSetPassword(grantToken);
          if (currentStepUp.action === 'password_change') void handlePasswordChange(grantToken);
        }}
      />
    </div>
  );
}
