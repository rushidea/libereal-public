'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  Check,
  Copy,
  Link2,
  Trash2,
  UserPlus,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
import Breadcrumb from '@/components/Breadcrumb';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import { EmptyState } from '@/components/ui';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { CUSTOMER_IDENTITY_OPTIONS } from '@/lib/identity-options';
import { INSTITUTION_TYPE_PRESETS } from '@/data/institution-profile';
import { uiSurfaces } from '@/lib/ui-surfaces';

type InvitationItem = {
  id: string;
  token: string | null;
  inviteeName: string;
  inviteeEmail: string | null;
  inviteePhone: string | null;
  inviteeIdentity: string | null;
  institutionType: string | null;
  institutionName: string | null;
  institutionUnit: string | null;
  department: string | null;
  institutionFacility: string | null;
  piLab: string | null;
  note: string | null;
  status: 'pending' | 'registered' | 'rewarded' | 'revoked' | 'expired';
  rewardPoints: number;
  acceptedAt: string | null;
  rewardedAt: string | null;
  revokedAt: string | null;
  expiresAt: string;
  createdAt: string;
};

type InviterProfile = {
  institutionType: string;
  institutionName: string;
  institutionUnit: string;
  department: string;
  institutionFacility: string;
  piLab: string;
};

type InvitationsPayload = {
  eligible: boolean;
  reason?: string;
  rewardPoints: number;
  stats: {
    total: number;
    pending: number;
    registered: number;
    rewarded: number;
    totalEarnedGreenPoints: number;
  };
  inviterProfile: InviterProfile | null;
  invitations: InvitationItem[];
};

const EMPTY_FORM = {
  inviteeName: '',
  inviteeEmail: '',
  inviteePhone: '',
  inviteeIdentity: '',
  institutionType: '',
  institutionName: '',
  institutionUnit: '',
  department: '',
  institutionFacility: '',
  piLab: '',
  note: '',
};

const STATUS_BADGE: Record<InvitationItem['status'], { label: string; className: string }> = {
  pending: { label: '待注册', className: uiSurfaces.badgeWarning },
  registered: { label: '已注册待认证', className: uiSurfaces.badgeInfo },
  rewarded: { label: '已获 2,000 绿分', className: uiSurfaces.badgeSuccess },
  revoked: { label: '已撤销', className: uiSurfaces.badge },
  expired: { label: '已过期', className: uiSurfaces.badge },
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function buildInviteUrl(token: string): string {
  if (typeof window === 'undefined') return `/register?invite=${encodeURIComponent(token)}`;
  return `${window.location.origin}/register?invite=${encodeURIComponent(token)}`;
}

export default function AccountInvitationsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [payload, setPayload] = useState<InvitationsPayload | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [latestUrl, setLatestUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [revokingId, setRevokingId] = useState('');

  const loadInvitations = useCallback(async () => {
    setLoadError('');
    try {
      const res = await fetch('/api/account/invitations', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data?.error || '邀请记录加载失败，请稍后重试');
        return;
      }
      setPayload(data as InvitationsPayload);
    } catch {
      setLoadError('网络错误，请稍后重试');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/login?callbackUrl=%2Faccount%2Finvitations');
      return;
    }
    if (status !== 'authenticated' || !session?.user?.id) return;
    let cancelled = false;
    fetch('/api/account/invitations', { cache: 'no-store' })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) {
          setLoadError(data?.error || '邀请记录加载失败，请稍后重试');
          return;
        }
        setLoadError('');
        setPayload(data as InvitationsPayload);
      })
      .catch(() => {
        if (!cancelled) setLoadError('网络错误，请稍后重试');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [router, session?.user?.id, status]);

  const handleCopy = async (url: string, key: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev));
      }, 2000);
    } catch {
      setFormError('复制失败，请手动选中链接复制');
    }
  };

  const handleFillMyInstitution = () => {
    const profile = payload?.inviterProfile;
    if (!profile) return;
    setForm((prev) => ({
      ...prev,
      institutionType: profile.institutionType || prev.institutionType,
      institutionName: profile.institutionName || prev.institutionName,
      institutionUnit: profile.institutionUnit || prev.institutionUnit,
      department: profile.department || prev.department,
      institutionFacility: profile.institutionFacility || prev.institutionFacility,
      piLab: profile.piLab || prev.piLab,
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setLatestUrl('');
    if (!form.inviteeName.trim()) {
      setFormError('请填写被邀请人姓名');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/account/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error || '生成邀请链接失败，请重试');
        return;
      }
      const token = data?.invitation?.token as string | undefined;
      if (token) {
        setLatestUrl(buildInviteUrl(token));
      }
      setForm(EMPTY_FORM);
      await loadInvitations();
    } catch {
      setFormError('网络错误，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    setFormError('');
    try {
      const res = await fetch(`/api/account/invitations/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error || '撤销失败，请重试');
        return;
      }
      await loadInvitations();
    } catch {
      setFormError('网络错误，请稍后重试');
    } finally {
      setRevokingId('');
    }
  };

  const inputClass = `w-full min-h-[44px] rounded-brand px-3.5 py-2.5 text-[length:var(--type-body)] ${uiSurfaces.input}`;
  const labelClass = `mb-1.5 block text-[length:var(--type-meta)] font-medium ${uiSurfaces.titleText}`;
  const rewardPointsLabel = (payload?.rewardPoints ?? 2000).toLocaleString('zh-CN');

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-[calc(var(--mobile-bottom-nav-height)+2rem)] lg:py-8">
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '账户', href: '/account' },
            { label: '邀请好友' },
          ]}
        />
        <div className="mt-5 flex flex-col gap-6 lg:flex-row lg:items-start">
          <AccountSidebar activeKey="invitations" />
          <div className="min-w-0 flex-1 space-y-6">
            <div>
              <h1 className={`text-[length:var(--type-display)] font-medium libereal-heading-balance ${uiSurfaces.titleText}`}>
                邀请好友
              </h1>
              <p className={`mt-1.5 text-[length:var(--type-body)] leading-relaxed tabular-nums ${uiSurfaces.mutedText}`}>
                预先填写同事或课题组成员的基本信息并生成专属邀请链接。对方通过链接完成注册并通过身份认证后，您和对方将各获得 {rewardPointsLabel} 绿色积分。
              </p>
            </div>

            {status === 'loading' || loading ? (
              <AccountRecordLoading shape="list" message="正在加载邀请记录…" />
            ) : loadError ? (
              <div role="alert" className={`flex items-start gap-2 rounded-brand-lg border p-4 text-[length:var(--type-body)] ${uiSurfaces.statusError}`}>
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{loadError}</span>
              </div>
            ) : !payload?.eligible ? (
              <section className={`rounded-brand-lg p-6 ${uiSurfaces.panelStrong}`}>
                <EmptyState
                  icon={<UserPlus className="h-6 w-6" />}
                  title="暂不可创建邀请链接"
                  body={payload?.reason || '账户审核通过后即可使用邀请功能。'}
                />
              </section>
            ) : (
              <>
                <section aria-label="邀请统计" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: '已发出邀请', value: payload.stats.total },
                    { label: '待注册', value: payload.stats.pending },
                    { label: '已获奖励人数', value: payload.stats.rewarded },
                    { label: '累计获得绿分', value: payload.stats.totalEarnedGreenPoints.toLocaleString('zh-CN') },
                  ].map((item) => (
                    <div key={item.label} className={`rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
                      <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>{item.label}</p>
                      <p className={`mt-1.5 text-xl font-medium tabular-nums ${uiSurfaces.titleText}`}>{item.value}</p>
                    </div>
                  ))}
                </section>

                <section className={`rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className={`text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>
                        生成专属邀请链接
                      </h2>
                      <p className={`mt-1 text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>
                        仅姓名必填，其余信息用于为对方自动预填注册表单，对方打开链接后仍可修改。链接有效期 30 天，单次使用。
                      </p>
                    </div>
                    {payload.inviterProfile?.institutionName && (
                      <button
                        type="button"
                        onClick={handleFillMyInstitution}
                        className={`${uiSurfaces.buttonSecondary} inline-flex min-h-[44px] items-center gap-1.5 px-3 text-[length:var(--type-card-button)]`}
                      >
                        <Building2 className="h-3.5 w-3.5" />
                        填入我的机构信息
                      </button>
                    )}
                  </div>

                  {formError && (
                    <div role="alert" className={`mb-4 flex items-center gap-2 rounded-brand border px-3.5 py-2.5 text-xs ${uiSurfaces.statusError}`}>
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  {latestUrl && (
                    <div className={`mb-4 rounded-brand border p-3.5 ${uiSurfaces.statusSuccess}`}>
                      <p className="text-xs font-medium">邀请链接已生成，发送给对方即可注册：</p>
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                        <code className={`min-w-0 flex-1 break-all rounded-brand border px-3 py-2 text-xs libereal-inline-code ${uiSurfaces.border} ${uiSurfaces.bgContainer} ${uiSurfaces.titleText}`}>
                          {latestUrl}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopy(latestUrl, 'latest')}
                          className={`${uiSurfaces.buttonPrimary} inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 px-4 text-xs`}
                        >
                          {copiedKey === 'latest' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                          {copiedKey === 'latest' ? '已复制' : '复制邀请链接'}
                        </button>
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleCreate} className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="invite-name" className={labelClass}>
                          被邀请人姓名 <span aria-hidden="true" className="text-[var(--brand-color-error-text)]">*</span>
                        </label>
                        <input
                          id="invite-name"
                          type="text"
                          required
                          maxLength={60}
                          placeholder="例如：张同学"
                          value={form.inviteeName}
                          onChange={(e) => setForm((prev) => ({ ...prev, inviteeName: e.target.value }))}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor="invite-identity" className={labelClass}>身份（选填）</label>
                        <select
                          id="invite-identity"
                          value={form.inviteeIdentity}
                          onChange={(e) => setForm((prev) => ({ ...prev, inviteeIdentity: e.target.value }))}
                          className={inputClass}
                        >
                          <option value="">暂不指定</option>
                          {CUSTOMER_IDENTITY_OPTIONS.map((option) => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="invite-email" className={labelClass}>邮箱（选填）</label>
                        <input
                          id="invite-email"
                          type="email"
                          maxLength={254}
                          placeholder="name@university.edu.cn"
                          value={form.inviteeEmail}
                          onChange={(e) => setForm((prev) => ({ ...prev, inviteeEmail: e.target.value }))}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor="invite-phone" className={labelClass}>手机号（选填）</label>
                        <input
                          id="invite-phone"
                          type="tel"
                          inputMode="tel"
                          maxLength={20}
                          placeholder="13800000000"
                          value={form.inviteePhone}
                          onChange={(e) => setForm((prev) => ({ ...prev, inviteePhone: e.target.value }))}
                          className={`${inputClass} tabular-nums`}
                        />
                      </div>
                      <div>
                        <label htmlFor="invite-inst-type" className={labelClass}>机构类型（选填）</label>
                        <select
                          id="invite-inst-type"
                          value={form.institutionType}
                          onChange={(e) => setForm((prev) => ({ ...prev, institutionType: e.target.value }))}
                          className={inputClass}
                        >
                          <option value="">暂不指定</option>
                          {INSTITUTION_TYPE_PRESETS.map((preset) => (
                            <option key={preset} value={preset}>{preset}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor="invite-inst-name" className={labelClass}>机构名称（选填）</label>
                        <input
                          id="invite-inst-name"
                          type="text"
                          maxLength={120}
                          placeholder="例如：XX 大学 / XX 研究院"
                          value={form.institutionName}
                          onChange={(e) => setForm((prev) => ({ ...prev, institutionName: e.target.value }))}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor="invite-inst-unit" className={labelClass}>学院 / 院区 / 所（选填）</label>
                        <input
                          id="invite-inst-unit"
                          type="text"
                          maxLength={120}
                          value={form.institutionUnit}
                          onChange={(e) => setForm((prev) => ({ ...prev, institutionUnit: e.target.value }))}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor="invite-department" className={labelClass}>学系 / 科室 / 部门（选填）</label>
                        <input
                          id="invite-department"
                          type="text"
                          maxLength={120}
                          value={form.department}
                          onChange={(e) => setForm((prev) => ({ ...prev, department: e.target.value }))}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor="invite-facility" className={labelClass}>楼栋 / 实验平台（选填）</label>
                        <input
                          id="invite-facility"
                          type="text"
                          maxLength={120}
                          value={form.institutionFacility}
                          onChange={(e) => setForm((prev) => ({ ...prev, institutionFacility: e.target.value }))}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label htmlFor="invite-pilab" className={labelClass}>PI 实验室 / 课题组（选填）</label>
                        <input
                          id="invite-pilab"
                          type="text"
                          maxLength={120}
                          value={form.piLab}
                          onChange={(e) => setForm((prev) => ({ ...prev, piLab: e.target.value }))}
                          className={inputClass}
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="invite-note" className={labelClass}>备注（选填，仅自己可见）</label>
                      <input
                        id="invite-note"
                        type="text"
                        maxLength={200}
                        placeholder="例如：同课题组新入学师妹"
                        value={form.note}
                        onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
                        className={inputClass}
                      />
                    </div>
                    <div className="pt-1">
                      <LoadingButton
                        type="submit"
                        loading={submitting}
                        loadingLabel="正在生成链接"
                        className={`${uiSurfaces.buttonPrimary} min-h-[44px] w-full sm:w-auto px-5`}
                      >
                        <Link2 className="h-4 w-4" />
                        生成邀请链接
                      </LoadingButton>
                    </div>
                  </form>
                </section>

                <section className={`rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
                  <h2 className={`mb-4 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>
                    已发出邀请
                  </h2>
                  {payload.invitations.length === 0 ? (
                    <EmptyState
                      icon={<UserPlus className="h-6 w-6" />}
                      title="暂无邀请记录"
                      body="在上方填写被邀请人信息并生成链接，即可邀请同事或课题组成员注册。"
                    />
                  ) : (
                    <ul className="divide-y divide-[var(--brand-color-hairline)]">
                      {payload.invitations.map((item) => {
                        const badge = STATUS_BADGE[item.status];
                        const inviteUrl = item.token ? buildInviteUrl(item.token) : null;
                        const sublineParts = [
                          item.institutionName,
                          item.institutionUnit,
                          item.piLab,
                          item.inviteeEmail,
                        ].filter(Boolean);
                        return (
                          <li key={item.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                                  {item.inviteeName}
                                </span>
                                <span className={badge.className}>{badge.label}</span>
                              </div>
                              {sublineParts.length > 0 && (
                                <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                                  {sublineParts.join(' · ')}
                                </p>
                              )}
                              <p className={`text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.mutedText}`}>
                                创建于 {formatDate(item.createdAt)} · 有效期至 {formatDate(item.expiresAt)}
                                {item.note ? ` · ${item.note}` : ''}
                              </p>
                            </div>
                            {item.status === 'pending' && inviteUrl && (
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(inviteUrl, item.id)}
                                  className={`${uiSurfaces.buttonSecondary} inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs`}
                                >
                                  {copiedKey === item.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                  {copiedKey === item.id ? '已复制' : '复制链接'}
                                </button>
                                <button
                                  type="button"
                                  disabled={revokingId === item.id}
                                  onClick={() => void handleRevoke(item.id)}
                                  className={`${uiSurfaces.buttonGhost} inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs text-[var(--brand-color-error-text)]`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {revokingId === item.id ? '撤销中…' : '撤销'}
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
