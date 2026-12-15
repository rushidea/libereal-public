'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import QRCode from 'qrcode';
import { startRegistration } from '@simplewebauthn/browser';
import { signOut, useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { AccountRecordLoading, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import AccountSidebar from '@/components/account/AccountSidebar';
import Breadcrumb from '@/components/Breadcrumb';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { uiSurfaces } from '@/lib/ui-surfaces';
import SecurityStepUpDialog, { PasswordInput } from '@/components/security/SecurityStepUpDialog';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { SecretField } from '@/components/ui/SecretField';
import { ClipboardButton } from '@/components/ui/ClipboardButton';
import OtpCodeInput from '@/components/security/OtpCodeInput';

type MfaStatus = {
  enabled: boolean;
  confirmedAt: string | null;
  lastVerifiedAt: string | null;
  passkeyEnabled?: boolean;
};

type SetupData = {
  secret: string;
  otpauthUrl: string;
};

type PasskeySummary = {
  id: string;
  name: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

type SecuritySession = {
  id: string;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string | null;
  current: boolean;
  device: {
    id: string;
    name: string | null;
    browser: string | null;
    operatingSystem: string | null;
    ip: string | null;
    lastSeenAt: string;
    createdAt: string;
  } | null;
};

type SecurityDevice = {
  id: string;
  name: string | null;
  browser: string | null;
  operatingSystem: string | null;
  ip: string | null;
  lastSeenAt: string;
  createdAt: string;
  sessionCount: number;
};

type SecurityEvent = {
  id: string;
  eventType: string;
  ip: string | null;
  device: string | null;
  metadata: Record<string, string>;
  createdAt: string;
};

type SecurityActivityRow = {
  id: string;
  label: string;
  occurredAt: string;
  ip: string | null;
  device: string;
  detail: string;
  session?: SecuritySession;
};

type SecurityStepUpAction = 'security_session_revoke' | 'security_device_remove';
type SecurityActionInput = {
  url: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  body?: Record<string, string>;
  stepUpAction?: SecurityStepUpAction;
};
type StepUpAction = 'passkey_add' | 'passkey_delete' | 'mfa_disable' | 'recovery_codes' | SecurityStepUpAction;
type IsCurrent = () => boolean;
type StepUpRequest = {
  action: StepUpAction;
  version: number;
  perform: (grantToken: string, isCurrent: IsCurrent) => Promise<void>;
};

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function AccountSecurityPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login?callbackUrl=/account/security');
  }, [router, status]);
  if (status !== 'authenticated' || !session?.user?.id) {
    return <AccountRecordLoading shape="detail" message="正在读取账户安全状态…" />;
  }
  const viewer = JSON.stringify([session.user.id, session.user.sessionId, session.user.role]);
  return <AccountSecurity key={viewer} viewer={viewer} />;
}

function AccountSecurity({ viewer }: { viewer: string }) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [mfaAvailable, setMfaAvailable] = useState(true);
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [setupPassword, setSetupPassword] = useState('');
  const [code, setCode] = useState('');
  const [setupError, setSetupError] = useState('');
  const [qrCodeUrl, setQrCodeUrl] = useState('');
  const [qrCodeError, setQrCodeError] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const activeRecoveryRegeneration = useRef<symbol | null>(null);
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [passkeyEnabled, setPasskeyEnabled] = useState(false);
  const [passkeyWorking, setPasskeyWorking] = useState(false);
  const [editingPasskeyId, setEditingPasskeyId] = useState<string | null>(null);
  const [passkeyNameDraft, setPasskeyNameDraft] = useState('');
  const [stepUpRequest, setStepUpRequest] = useState<StepUpRequest | null>(null);
  const pendingStepUp = useRef<StepUpRequest | null>(null);
  const [securitySessions, setSecuritySessions] = useState<SecuritySession[]>([]);
  const [securityDevices, setSecurityDevices] = useState<SecurityDevice[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [securityLoading, setSecurityLoading] = useState(true);
  const [securityWorking, setSecurityWorking] = useState(false);
  const [editingDevice, setEditingDevice] = useState<{ id: string; version: number } | null>(null);
  const [deviceNameDraft, setDeviceNameDraft] = useState('');
  const [recordVersion, setRecordVersion] = useState(0);
  const editingDeviceId = editingDevice?.version === recordVersion ? editingDevice.id : null;
  const liveVersion = useRef<number | null>(null);
  const { requestConfirmation, confirmation } = useAccountConfirmation(JSON.stringify([viewer, recordVersion]));
  const activeStepUp = stepUpRequest?.version === recordVersion ? stepUpRequest : null;
  const stepUpAction = activeStepUp?.action;

  useLayoutEffect(() => () => {
    activeRecoveryRegeneration.current = null;
  }, []);

  useLayoutEffect(() => {
    liveVersion.current = recordVersion;
    if (pendingStepUp.current?.version !== recordVersion) pendingStepUp.current = null;
    return () => { liveVersion.current = null; };
  }, [recordVersion]);

  function requestStepUp(action: StepUpAction, perform: StepUpRequest['perform']) {
    if (liveVersion.current !== recordVersion || pendingStepUp.current) return;
    const request = { action, version: recordVersion, perform };
    pendingStepUp.current = request;
    setStepUpRequest(request);
  }

  function consumeStepUp(request: StepUpRequest) {
    if (pendingStepUp.current !== request || liveVersion.current !== request.version) return false;
    pendingStepUp.current = null;
    setStepUpRequest(null);
    return true;
  }

  function confirmSecurityAction(title: string, description: string, confirmLabel: string, perform: (isCurrent: IsCurrent) => void | Promise<void>) {
    requestConfirmation({ title, description, variant: 'destructive', confirmLabel, perform, failureMessage: '安全中心操作失败' });
  }

  const readError = useCallback(async (response: Response, fallback: string): Promise<string> => {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    if (response.status === 403 && data?.error === 'Password confirmation required') return '首次设置需要输入当前账户密码。';
    if (response.status === 403) return '此操作需要再次确认身份，请重新验证后再试。';
    if (response.status === 409 && data?.error === '至少需要保留一个验证器') return '至少需要保留一个验证器。';
    if (response.status === 404 && data?.error === 'Not found') return '双因素认证功能当前未开放。';
    return data?.error || fallback;
  }, []);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/auth/mfa/status', { cache: 'no-store' });
      if (liveVersion.current === null) return;
      if (response.status === 404) {
        setMfaAvailable(false);
        setStatus({ enabled: false, confirmedAt: null, lastVerifiedAt: null, passkeyEnabled: false });
        setRecordVersion(version => version + 1);
        return;
      }
      if (!response.ok) throw new Error(await readError(response, '无法读取双因素认证状态'));
      const data = await response.json() as MfaStatus;
      if (liveVersion.current === null) return;
      setMfaAvailable(true);
      setStatus(data);
      setRecordVersion(version => version + 1);
    } catch (error) {
      if (liveVersion.current !== null) showNotice(error instanceof Error ? error.message : '无法读取双因素认证状态', 'error');
    } finally {
      setLoading(false);
    }
  }, [readError, showNotice]);

  const loadPasskeys = useCallback(async () => {
    try {
      const response = await fetch('/api/authenticator/passkey', { cache: 'no-store' });
      if (!response.ok) throw new Error(await readError(response, '无法读取通行密钥状态'));
      const data = await response.json() as { enabled?: boolean; passkeys?: PasskeySummary[] };
      if (liveVersion.current === null) return;
      setPasskeyEnabled(data.enabled === true);
      setPasskeys(data.passkeys ?? []);
      setRecordVersion(version => version + 1);
    } catch (error) {
      if (liveVersion.current !== null) showNotice(error instanceof Error ? error.message : '无法读取通行密钥状态', 'error');
    }
  }, [readError, showNotice]);

  const loadSecurityCenter = useCallback(async () => {
    setSecurityLoading(true);
    try {
      const [sessionsResponse, devicesResponse, eventsResponse] = await Promise.all([
        fetch('/api/account/security/sessions', { cache: 'no-store' }),
        fetch('/api/account/security/devices', { cache: 'no-store' }),
        fetch('/api/account/security/events', { cache: 'no-store' }),
      ]);
      if (!sessionsResponse.ok) throw new Error(await readError(sessionsResponse, '无法读取会话列表'));
      if (!devicesResponse.ok) throw new Error(await readError(devicesResponse, '无法读取设备列表'));
      if (!eventsResponse.ok) throw new Error(await readError(eventsResponse, '无法读取安全活动'));
      const [sessions, devices, events] = await Promise.all([
        sessionsResponse.json() as Promise<{ sessions: SecuritySession[] }>,
        devicesResponse.json() as Promise<{ devices: SecurityDevice[] }>,
        eventsResponse.json() as Promise<{ events: SecurityEvent[] }>,
      ]);
      if (liveVersion.current === null) return;
      setSecuritySessions(sessions.sessions ?? []);
      setSecurityDevices(devices.devices ?? []);
      setSecurityEvents(events.events ?? []);
      setRecordVersion(version => version + 1);
    } catch (error) {
      if (liveVersion.current !== null) showNotice(error instanceof Error ? error.message : '无法读取安全中心数据', 'error');
    } finally {
      setSecurityLoading(false);
    }
  }, [readError, showNotice]);

  useEffect(() => {
    void loadStatus();
    void loadPasskeys();
    void loadSecurityCenter();
  }, [loadPasskeys, loadSecurityCenter, loadStatus]);

  useEffect(() => {
    let cancelled = false;
    setQrCodeUrl('');
    setQrCodeError(false);
    if (!setup?.otpauthUrl) return () => { cancelled = true; };

    void QRCode.toDataURL(setup.otpauthUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 220,
      color: { dark: '#111827', light: '#ffffff' },
    }).then((dataUrl) => {
      if (!cancelled) setQrCodeUrl(dataUrl);
    }).catch(() => {
      if (!cancelled) setQrCodeError(true);
    });

    return () => { cancelled = true; };
  }, [setup?.otpauthUrl]);

  async function startSetup() {
    setWorking(true);
    clearNotice();
    try {
      const response = await fetch('/api/auth/mfa/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: setupPassword }),
      });
      if (!response.ok) throw new Error(await readError(response, '无法开始双因素认证设置'));
      const data = await response.json() as SetupData;
      if (liveVersion.current === null) return;
      setSetup(data);
      setCode('');
      setSetupError('');
    } catch (error) {
      if (liveVersion.current !== null) showNotice(error instanceof Error ? error.message : '无法开始双因素认证设置', 'error');
    } finally {
      setWorking(false);
    }
  }

  async function confirmSetup() {
    if (working) return;
    if (!/^\d{6}$/.test(code)) {
      setSetupError('请输入验证器显示的 6 位验证码。');
      return;
    }
    setWorking(true);
    setSetupError('');
    clearNotice();
    try {
      const response = await fetch('/api/auth/mfa/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (!response.ok) throw new Error(await readError(response, '双因素认证确认失败'));
      const data = await response.json() as { recoveryCodes: string[] };
      if (liveVersion.current === null) return;
      setRecoveryCodes(data.recoveryCodes);
      setSetup(null);
      setCode('');
      setSetupError('');
      setStatus({ enabled: true, confirmedAt: new Date().toISOString(), lastVerifiedAt: new Date().toISOString(), passkeyEnabled: status?.passkeyEnabled ?? false });
      setRecordVersion(version => version + 1);
      showNotice('双因素认证已启用，请立即保存恢复码。', 'success');
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : '双因素认证确认失败');
    } finally {
      setWorking(false);
    }
  }

  async function regenerateRecoveryCodes(stepUpToken: string, canDispatch: IsCurrent) {
    if (!canDispatch() || activeRecoveryRegeneration.current !== null) return;
    // Once submitted, this keyed viewer owns the one-time response even if unrelated records refresh.
    const operation = Symbol();
    activeRecoveryRegeneration.current = operation;
    setWorking(true);
    clearNotice();
    try {
      const response = await fetch('/api/auth/mfa/recovery-codes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stepUpToken }) });
      if (!response.ok) throw new Error(await readError(response, '恢复码生成失败'));
      const data = await response.json() as { recoveryCodes: string[] };
      if (activeRecoveryRegeneration.current !== operation) return;
      setRecoveryCodes(data.recoveryCodes);
      showNotice('新恢复码已生成，旧恢复码已全部失效。', 'success');
    } catch (error) {
      if (activeRecoveryRegeneration.current === operation) {
        showNotice(error instanceof Error ? error.message : '恢复码生成失败', 'error');
      }
    } finally {
      if (activeRecoveryRegeneration.current === operation) {
        activeRecoveryRegeneration.current = null;
        setWorking(false);
      }
    }
  }

  function confirmDisableMfa() {
    confirmSecurityAction('关闭双因素认证？', '关闭后，恢复码也会立即失效。', '验证身份后关闭', (isCurrent) => {
      if (isCurrent() && status?.enabled) requestStepUp('mfa_disable', disableMfa);
    });
  }

  async function disableMfa(stepUpToken: string, isCurrent: IsCurrent) {
    if (!isCurrent()) return;
    setWorking(true);
    clearNotice();
    try {
      const response = await fetch('/api/auth/mfa/disable', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stepUpToken }) });
      if (!response.ok) throw new Error(await readError(response, '关闭双因素认证失败'));
      if (!isCurrent()) return;
      setStatus({ enabled: false, confirmedAt: null, lastVerifiedAt: null });
      setRecordVersion(version => version + 1);
      setRecoveryCodes([]);
      showNotice('双因素认证已关闭。', 'success');
    } catch (error) {
      if (isCurrent()) showNotice(error instanceof Error ? error.message : '关闭双因素认证失败', 'error');
    } finally {
      setWorking(false);
    }
  }

  async function registerPasskey(stepUpToken: string, isCurrent: IsCurrent) {
    if (!isCurrent()) return;
    setPasskeyWorking(true);
    clearNotice();
    try {
      const optionsResponse = await fetch('/api/authenticator/passkey/register/options', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stepUpToken }) });
      const optionsBody = await optionsResponse.json().catch(() => null) as { error?: string } | null;
      if (!optionsResponse.ok) throw new Error(optionsBody?.error || '无法开始添加通行密钥');
      if (!isCurrent()) return;
      const creation = await startRegistration({
        optionsJSON: optionsBody as Parameters<typeof startRegistration>[0]['optionsJSON'],
      });
      if (!isCurrent()) return;
      const verifyResponse = await fetch('/api/authenticator/passkey/register/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: creation, name: '本机通行密钥', stepUpToken }),
      });
      const verifyBody = await verifyResponse.json().catch(() => null) as { error?: string } | null;
      if (!verifyResponse.ok) throw new Error(verifyBody?.error || '通行密钥添加失败');
      if (!isCurrent()) return;
      showNotice('通行密钥已添加。', 'success');
      await loadPasskeys();
    } catch (error) {
      if (isCurrent()) showNotice(error instanceof Error ? error.message : '通行密钥添加失败', 'error');
    } finally {
      setPasskeyWorking(false);
    }
  }

  function confirmRemovePasskey(passkey: PasskeySummary) {
    confirmSecurityAction('删除通行密钥？', `删除“${passkey.name || '通行密钥'}”后，将无法再使用它登录。`, '验证身份后删除', (isCurrent) => {
      if (isCurrent()) requestStepUp('passkey_delete', (grantToken, isStepUpCurrent) => removePasskey(passkey, grantToken, isStepUpCurrent));
    });
  }

  async function removePasskey(passkey: PasskeySummary, stepUpToken: string, isCurrent: IsCurrent) {
    if (!isCurrent()) return;
    setPasskeyWorking(true);
    clearNotice();
    try {
      const response = await fetch(`/api/authenticator/passkey/${encodeURIComponent(passkey.id)}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stepUpToken }) });
      if (!response.ok) throw new Error(await readError(response, '通行密钥删除失败'));
      if (!isCurrent()) return;
      showNotice('通行密钥已删除。', 'success');
      await loadPasskeys();
    } catch (error) {
      if (isCurrent()) showNotice(error instanceof Error ? error.message : '通行密钥删除失败', 'error');
    } finally {
      setPasskeyWorking(false);
    }
  }

  function beginRenamePasskey(passkey: PasskeySummary) {
    setEditingPasskeyId(passkey.id);
    setPasskeyNameDraft(passkey.name || '');
  }

  function cancelRenamePasskey() {
    const returnTo = editingPasskeyId;
    setEditingPasskeyId(null);
    setPasskeyNameDraft('');
    if (returnTo) requestAnimationFrame(() => document.getElementById(`rename-passkey-${returnTo}`)?.focus());
  }

  async function savePasskeyName(passkey: PasskeySummary) {
    if (passkeyWorking) return;
    const name = passkeyNameDraft.trim();
    if (!name || name.length > 80) {
      showNotice('请输入 1 至 80 个字符的通行密钥名称。', 'error');
      return;
    }
    setPasskeyWorking(true);
    clearNotice();
    try {
      const response = await fetch(`/api/authenticator/passkey/${encodeURIComponent(passkey.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) throw new Error(await readError(response, '通行密钥名称修改失败'));
      if (liveVersion.current === null) return;
      cancelRenamePasskey();
      showNotice('通行密钥名称已修改。', 'success');
      await loadPasskeys();
    } catch (error) {
      if (liveVersion.current !== null) showNotice(error instanceof Error ? error.message : '通行密钥名称修改失败', 'error');
    } finally {
      setPasskeyWorking(false);
    }
  }

  async function securityAction(input: SecurityActionInput, successText: string, isCurrent: IsCurrent, onSuccess?: (response: Response, isCurrent: IsCurrent) => Promise<void>, stepUpToken?: string) {
    if (!isCurrent()) return;
    setSecurityWorking(true);
    clearNotice();
    try {
      const response = await fetch(input.url, {
        method: input.method,
        headers: input.body ? { 'Content-Type': 'application/json' } : undefined,
        body: input.body ? JSON.stringify({ ...input.body, ...(stepUpToken ? { stepUpToken } : {}) }) : undefined,
      });
      if (!response.ok) {
        const data = await response.clone().json().catch(() => null) as { error?: string } | null;
        if (!isCurrent()) return;
        if (!stepUpToken && input.stepUpAction && response.status === 403 && data?.error === 'SECURITY_STEP_UP_REQUIRED') {
          requestStepUp(input.stepUpAction, (grantToken, isStepUpCurrent) => securityAction(input, successText, isStepUpCurrent, onSuccess, grantToken));
          return;
        }
        throw new Error(await readError(response, '安全中心操作失败'));
      }
      if (!isCurrent()) return;
      if (onSuccess) {
        await onSuccess(response, isCurrent);
      } else {
        await loadSecurityCenter();
      }
      if (liveVersion.current !== null) showNotice(successText, 'success');
    } catch (error) {
      if (isCurrent()) showNotice(error instanceof Error ? error.message : '安全中心操作失败', 'error');
    } finally {
      setSecurityWorking(false);
    }
  }

  function revokeSession(session: SecuritySession) {
    if (session.current) return;
    confirmSecurityAction('退出这个会话？', '该会话将立即退出。', '退出会话', (isCurrent) =>
      securityAction(
        { url: '/api/account/security/sessions', method: 'POST', body: { action: 'revoke', sessionRecordId: session.id }, stepUpAction: 'security_session_revoke' },
        '会话已退出。',
        isCurrent,
      ),
    );
  }

  function revokeOtherSessions() {
    confirmSecurityAction('退出其他设备？', '其他设备上的会话将立即退出。', '退出其他设备', (isCurrent) =>
      securityAction(
        { url: '/api/account/security/sessions', method: 'POST', body: { action: 'revoke-others' }, stepUpAction: 'security_session_revoke' },
        '其他设备上的会话已退出。',
        isCurrent,
      ),
    );
  }

  function revokeAllSessions() {
    confirmSecurityAction('退出全部设备？', '当前会话也会失效。', '退出全部设备', (isCurrent) =>
      securityAction(
        { url: '/api/account/security/sessions', method: 'POST', body: { action: 'revoke-all' }, stepUpAction: 'security_session_revoke' },
        '全部会话已退出。',
        isCurrent,
        async () => { await signOut({ callbackUrl: '/login?security=sessions-revoked' }); },
      ),
    );
  }

  function beginRenameDevice(device: SecurityDevice) {
    setEditingDevice({ id: device.id, version: recordVersion });
    setDeviceNameDraft(device.name || `${device.browser || '未知浏览器'} · ${device.operatingSystem || '未知系统'}`);
  }

  function cancelRenameDevice() {
    setEditingDevice(null);
    setDeviceNameDraft('');
    if (editingDeviceId) requestAnimationFrame(() => document.getElementById(`rename-device-${editingDeviceId}`)?.focus());
  }

  function saveDeviceName(device: SecurityDevice) {
    cancelRenameDevice();
    void securityAction(
      { url: '/api/account/security/devices', method: 'PATCH', body: { deviceId: device.id, name: deviceNameDraft } },
      '设备名称已更新。',
      () => liveVersion.current === recordVersion,
    );
  }

  function removeDevice(device: SecurityDevice) {
    confirmSecurityAction('移除这个设备？', '移除后，该设备的关联会话也会退出。', '移除设备', (isCurrent) =>
      securityAction(
        { url: '/api/account/security/devices', method: 'DELETE', body: { deviceId: device.id }, stepUpAction: 'security_device_remove' },
        '设备已移除。',
        isCurrent,
        async (response, isStillCurrent) => {
          const result = await response.json().catch(() => null) as { current?: boolean } | null;
          if (!isStillCurrent()) return;
          if (result?.current) await signOut({ callbackUrl: '/login?security=device-removed' });
          else await loadSecurityCenter();
        },
      ),
    );
  }

  function eventLabel(eventType: string): string {
    const labels: Record<string, string> = {
      LOGIN_SUCCESS: '登录成功',
      LOGIN_FAILED: '登录失败',
      MFA_ENABLED: '启用双因素认证',
      MFA_DISABLED: '关闭双因素认证',
      MFA_FAILED: '双因素认证失败',
      MFA_SUCCESS: '双因素认证成功',
      RECOVERY_USED: '使用恢复码',
      RECOVERY_CODES_REGENERATED: '重新生成恢复码',
      PASSKEY_CREATED: '添加通行密钥',
      PASSKEY_DELETED: '删除通行密钥',
      PASSKEY_LOGIN_SUCCESS: '通行密钥登录成功',
      PASSKEY_LOGIN_FAILED: '通行密钥登录失败',
      AUTHENTICATOR_DATA_CONFLICT: '认证器数据异常',
    };
    return labels[eventType] || eventType;
  }

  function reasonLabel(reason: string | undefined): string {
    const labels: Record<string, string> = {
      invalid_code: '验证码错误',
      rate_limited: '触发限流',
      challenge_expired: '验证请求过期',
      challenge_replayed: '验证请求重复使用',
      recovery_code_used: '使用恢复码',
    };
    return reason ? labels[reason] || '安全校验失败' : '';
  }

  const securityActivityRows: SecurityActivityRow[] = [
    ...securitySessions.map((session) => ({
      id: `session-${session.id}`,
      label: session.current ? '当前登录会话' : '登录会话',
      occurredAt: session.lastSeenAt,
      ip: session.ip || session.device?.ip || null,
      device: session.device?.name || [session.device?.browser, session.device?.operatingSystem].filter(Boolean).join(' · ') || '未知设备',
      detail: session.current ? '当前会话' : '',
      session,
    })),
    ...securityEvents.map((event) => ({
      id: `event-${event.id}`,
      label: eventLabel(event.eventType),
      occurredAt: event.createdAt,
      ip: event.ip,
      device: event.device || '未知设备',
      detail: event.metadata.reason ? reasonLabel(event.metadata.reason) : '',
    })),
  ].sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt));

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex-1">
        <div className="max-w-7xl mx-auto px-4 pb-28 sm:px-6 sm:pb-12">
          <Breadcrumb items={[{ label: '首页', href: '/' }, { label: '我的账户', href: '/account' }, { label: '账户安全' }]} />

          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <AccountSidebar activeKey="security" />
            <div className="min-w-0 max-w-4xl flex-1">
          <section className="mb-6 rounded-brand-lg libereal-panel p-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 text-[var(--brand-color-text-interactive)]" size={24} aria-hidden="true" />
              <div>
                <h1 className="text-[length:var(--type-display)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">账户安全</h1>
                <p className="mt-1 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">使用验证器为登录增加一层保护。恢复码只显示一次，请保存到安全位置。</p>
              </div>
            </div>
          </section>

          {notice && <div className="mb-6">{notice}</div>}
          {confirmation}

          {loading ? (
            <AccountRecordLoading inline shape="detail" message="正在读取账户安全状态…" />
          ) : status && (
            <div className="flex flex-col">
              <section className="mb-6 rounded-brand-lg libereal-panel p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <LockKeyhole className={`mt-0.5 ${status.enabled ? 'text-[var(--brand-color-success-text)]' : uiSurfaces.textSecondary}`} size={22} aria-hidden="true" />
                    <div>
                      <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">验证器应用</h2>
                      <p className="mt-1 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
                        {status.enabled ? '已启用。密码、Google、微信和小程序登录都会要求验证。' : '尚未启用。可使用 Google Authenticator、Microsoft Authenticator、腾讯身份验证器、Apple 密码、Authy、1Password 或 Bitwarden 等验证器应用。'}
                      </p>
                    </div>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-[length:var(--type-meta)] font-medium ${status.enabled ? 'bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]' : 'bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]'}`}>
                    {status.enabled ? '已启用' : '未启用'}
                  </span>
                </div>

                {!mfaAvailable ? (
                  <p className="mt-5 rounded-xl border border-dashed border-[var(--surface-border)] px-4 py-5 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">双因素认证功能当前未开放。</p>
                ) : status.enabled ? (
                  <div className="mt-5 grid gap-3 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)] sm:grid-cols-2">
                    <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-3">
                      <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">启用时间</p>
                      <p className="mt-1 font-medium text-[var(--brand-color-text)]"><span className="tabular-nums">{formatDate(status.confirmedAt)}</span></p>
                    </div>
                    <div className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-3">
                      <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">最近验证</p>
                      <p className="mt-1 font-medium text-[var(--brand-color-text)]"><span className="tabular-nums">{formatDate(status.lastVerifiedAt)}</span></p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-5 space-y-3">
                    <div className="max-w-md">
                      <label htmlFor="mfa-password" className="block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">当前账户密码</label>
                      <PasswordInput id="mfa-password" label="当前账户密码" value={setupPassword} onChange={(event) => setSetupPassword(event.target.value)} autoComplete="current-password" placeholder="首次设置双因素认证时需要输入" className="mt-1" />
                    </div>
                    <LoadingButton loading={working} loadingLabel="正在准备双因素认证" onClick={startSetup} disabled={!setupPassword} className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>开始设置</LoadingButton>
                  </div>
                )}

                {status.enabled && (
                  <div className="mt-5 flex flex-wrap gap-3 border-t border-[var(--surface-border)] pt-4">
                    <button type="button" onClick={() => requestStepUp('recovery_codes', regenerateRecoveryCodes)} disabled={working} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--brand-color-bg-container)] px-4 py-2.5 font-medium text-[var(--brand-color-text)] transition hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text-interactive-hover)] disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[var(--brand-color-focus-ring-readable)] focus:ring-offset-2 focus:ring-offset-[var(--brand-color-bg-container)] text-[length:var(--type-button)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] min-w-[44px]">
                      <RefreshCw size={16} />
                      重新生成恢复码
                    </button>
                  </div>
                )}
                {status.enabled && (
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--surface-border)] pt-4">
                    <LoadingButton loading={working} loadingLabel="正在更新双因素认证" onClick={confirmDisableMfa} className={`${uiSurfaces.buttonDanger} dark:text-red-200! hover:bg-[var(--brand-color-error-bg)]!`}>
                      关闭双因素认证
                    </LoadingButton>
                    <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>关闭后，现有恢复码会立即失效。</p>
                  </div>
                )}
              </section>

              {!setup && recoveryCodes.length > 0 && (
                <section className="mb-6 rounded-brand-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-5 shadow-sm" role="alert">
                  <h2 className="flex items-center gap-2 text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance"><AlertCircle size={18} />立即保存恢复码</h2>
                  <p className="mt-2 text-[length:var(--type-body)] text-[var(--brand-color-text)]">每个恢复码只能使用一次。离开此页面后不会再次显示，请不要把它们发送给任何人。</p>
                  <div className="mt-4 space-y-2 tabular-nums">
                    {recoveryCodes.map((recoveryCode, index) => (
                      <SecretField key={recoveryCode} value={recoveryCode} label={`恢复码 ${index + 1}`} copyable={false} />
                    ))}
                  </div>
                  <div className="mt-4"><ClipboardButton label="复制全部恢复码" value={recoveryCodes.join('\n')} /></div>
                </section>
              )}

              {setup && (
                <section className="mb-6 rounded-brand-lg border border-[var(--brand-color-primary-border)] bg-[var(--surface-muted)] p-5 shadow-sm">
                  <h2 className="flex items-center gap-2 text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance"><KeyRound size={18} className="text-[var(--brand-color-text-interactive)]" />绑定验证器应用</h2>
                  <p className="mt-2 text-[length:var(--type-body)] text-[var(--brand-color-text)]">使用验证器应用扫描二维码，然后输入应用生成的 6 位验证码完成绑定。</p>
                  <div className="mt-4 space-y-3">
                    <div className="flex flex-col items-center gap-3 rounded-xl border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-bg-container)] p-4 sm:flex-row sm:items-start">
                      <div className="flex aspect-square w-[220px] max-w-full shrink-0 items-center justify-center rounded-lg border border-[var(--surface-border)] bg-[var(--brand-color-bg-container)] p-2" aria-live="polite">
                        {qrCodeUrl ? (
                          <Image src={qrCodeUrl} alt="扫描以添加验证器" width={204} height={204} unoptimized className="h-auto max-w-full" />
                        ) : (
                          <span className="px-4 text-center text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{qrCodeError ? '二维码生成失败，请使用下方 URI 或密钥。' : '正在生成二维码…'}</span>
                        )}
                      </div>
                      <div className="text-[length:var(--type-body)] text-[var(--brand-color-text)]">
                        <p className="font-medium text-[var(--brand-color-text)]">扫码添加</p>
                        <p className="mt-1 leading-6">打开 Google Authenticator、Microsoft Authenticator、腾讯身份验证器、Apple 密码、Authy、1Password 或 Bitwarden 等验证器应用，扫描左侧二维码。</p>
                        <p className="mt-2 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">二维码仅在当前页面本地生成，不会上传设置密钥。</p>
                      </div>
                    </div>
                    <SecretField label="手动设置密钥" value={setup.secret} />
                    <SecretField label="设置链接（可选）" value={setup.otpauthUrl} />
                    <form onSubmit={(event) => { event.preventDefault(); void confirmSetup(); }} aria-busy={working}>
                      <label htmlFor="mfa-code" className={`block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>验证器验证码</label>
                      <p id="mfa-code-help" className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>输入应用显示的 6 位验证码。</p>
                      <OtpCodeInput id="mfa-code" value={code} onChange={(value) => { setCode(value); setSetupError(''); }} readOnly={working} invalid={Boolean(setupError)} describedBy={setupError ? 'mfa-code-help mfa-code-error' : 'mfa-code-help'} className="mt-2" />
                      <LoadingButton type="submit" loading={working} loadingLabel="正在确认验证码" disabled={code.length !== 6} className={`mt-4 ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>确认并启用</LoadingButton>
                      {setupError && <p id="mfa-code-error" className={`mt-3 text-[length:var(--type-body)] ${uiSurfaces.statusError} dark:text-red-200`} role="alert">{setupError}</p>}
                    </form>
                  </div>
                </section>
              )}

              {passkeyEnabled && (
              <section className="mb-6 rounded-brand-lg libereal-panel p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">通行密钥</h2>
                    <p className="mt-1 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">使用设备生物识别或系统密钥登录。添加和删除通行密钥前，需要再次确认身份。</p>
                  </div>
                  <LoadingButton loading={passkeyWorking} loadingLabel="正在添加通行密钥" onClick={() => requestStepUp('passkey_add', registerPasskey)} className={uiSurfaces.buttonSecondary}>添加通行密钥</LoadingButton>
                </div>
                {passkeys.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-dashed border-[var(--surface-border)] px-4 py-4 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">尚未添加通行密钥。</p>
                ) : (
                  <div className="mt-4 space-y-2">
                    {passkeys.map((passkey) => (
                      <div key={passkey.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-3">
                        {editingPasskeyId === passkey.id ? (
                          <form className="w-full min-w-0" aria-busy={passkeyWorking} onSubmit={(event) => { event.preventDefault(); void savePasskeyName(passkey); }} onKeyDown={(event) => { if (event.key === 'Escape' && !passkeyWorking) cancelRenamePasskey(); }}>
                            <label htmlFor={`passkey-name-${passkey.id}`} className={`block text-[length:var(--type-body)] ${uiSurfaces.titleText}`}>通行密钥名称</label>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <input id={`passkey-name-${passkey.id}`} value={passkeyNameDraft} onChange={(event) => setPasskeyNameDraft(event.target.value.slice(0, 80))} maxLength={80} autoFocus readOnly={passkeyWorking} className={`min-h-[44px] min-w-0 basis-full px-3 py-2 text-[length:var(--type-body)] sm:flex-1 ${uiSurfaces.input}`} />
                              <button type="submit" disabled={passkeyWorking || !passkeyNameDraft.trim()} className={`min-h-[44px] text-[length:var(--type-button)] ${uiSurfaces.primaryButton} disabled:opacity-60`}>{passkeyWorking ? '保存中…' : '保存'}</button>
                              <button type="button" onClick={cancelRenamePasskey} disabled={passkeyWorking} className={`min-h-[44px] text-[length:var(--type-button)] ${uiSurfaces.button} disabled:opacity-60`}>取消</button>
                            </div>
                          </form>
                        ) : (
                          <div className="min-w-0">
                            <p className="truncate text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">{passkey.name || '通行密钥'}</p>
                            <p className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">添加于 {formatDate(passkey.createdAt)}{passkey.lastUsedAt ? ` · 最近使用 ${formatDate(passkey.lastUsedAt)}` : ''}</p>
                          </div>
                        )}
                        {editingPasskeyId !== passkey.id && (
                          <div className="flex flex-wrap gap-2">
                            <button id={`rename-passkey-${passkey.id}`} type="button" onClick={() => beginRenamePasskey(passkey)} disabled={passkeyWorking} aria-label={`重命名通行密钥 ${passkey.name || ''}`.trim()} className={`min-h-[44px] text-[length:var(--type-button)] ${uiSurfaces.button} disabled:opacity-60`}>重命名</button>
                            <button type="button" onClick={() => confirmRemovePasskey(passkey)} disabled={passkeyWorking} aria-label={`删除通行密钥 ${passkey.name || ''}`.trim()} className={`min-h-[44px] text-[length:var(--type-button)] ${uiSurfaces.buttonDanger} dark:text-red-200! hover:bg-[var(--brand-color-error-bg)]! disabled:opacity-60`}>删除</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>)}

              <section className="mb-6 rounded-brand-lg libereal-panel p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">会话、设备与安全活动</h2>
                    <p className="mt-1 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">查看登录设备、最近活动和登录地址。</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={revokeOtherSessions} disabled={securityWorking} className="min-h-[44px] rounded-lg border border-[var(--surface-border)] bg-[var(--brand-color-bg-container)] px-3 py-2 font-medium text-[var(--brand-color-text)] transition hover:border-[var(--brand-color-primary-border-hover)] hover:text-[var(--brand-color-text-interactive-hover)] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)] min-w-[44px]">退出其他设备</button>
                    <button type="button" onClick={revokeAllSessions} disabled={securityWorking} className="min-h-[44px] rounded-lg border border-[var(--brand-color-error-border)] bg-[var(--brand-color-bg-container)] px-3 py-2 font-medium text-[var(--brand-color-error-text)] dark:text-red-200 transition hover:bg-[var(--brand-color-error-bg)] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] text-[length:var(--type-button)] min-w-[44px]">退出全部设备</button>
                  </div>
                </div>

                {securityLoading ? (
                  <div className="mt-5"><AccountRecordLoading inline shape="table" message="正在读取会话与设备…" /></div>
                ) : (
                  <>
                    <div className="mt-5 divide-y tabular-nums divide-[var(--surface-border)] rounded-xl border border-[var(--surface-border)] bg-[var(--surface-muted)]">
                        <div className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,6rem)] gap-4 px-4 py-2.5 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)] sm:grid">
                          <span>活动</span>
                          <span>时间</span>
                          <span>IP 地址</span>
                          <span>设备</span>
                          <span>操作</span>
                        </div>
                        {securityActivityRows.length === 0 ? (
                          <p className="px-4 py-5 text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">暂无会话或安全活动记录。</p>
                        ) : securityActivityRows.map((row) => (
                          <div key={row.id} className="grid grid-cols-2 items-start gap-x-4 gap-y-2 px-4 py-3 text-[length:var(--type-body)] sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,6rem)] sm:items-center sm:gap-4">
                            <div className="min-w-0 font-medium text-[var(--brand-color-text)]">
                              <span className="mb-0.5 block text-[length:var(--type-card-meta)] font-normal text-[var(--brand-color-text-secondary)] sm:hidden">活动</span>
                              {row.label}
                              {row.detail && <span className="ml-2 text-[length:var(--type-meta)] font-normal text-[var(--brand-color-text-secondary)]">{row.detail}</span>}
                            </div>
                            <span className="min-w-0 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] break-words tabular-nums"><span className="mb-0.5 block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:hidden">时间</span>{formatDate(row.occurredAt)}</span>
                            <span className="min-w-0 break-words text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]"><span className="mb-0.5 block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:hidden">IP 地址</span>{row.ip || '未记录'}</span>
                            <span className="min-w-0 break-words text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]" title={row.device}><span className="mb-0.5 block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:hidden">设备</span>{row.device}</span>
                            <span className="col-span-2 flex items-center justify-end sm:col-span-1 sm:justify-start">
                              <span className="mr-2 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:hidden">操作</span>
                              {row.session && !row.session.current ? (
                                <button type="button" onClick={() => revokeSession(row.session!)} disabled={securityWorking} className="min-h-[44px] rounded-lg px-2 py-1 font-medium text-[var(--brand-color-error-text)] dark:text-red-200 transition hover:bg-[var(--brand-color-error-bg)] disabled:opacity-60 text-[length:var(--type-button)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)] min-w-[44px]">退出</button>
                              ) : '—'}
                            </span>
                          </div>
                        ))}
                    </div>

                    {securityDevices.length > 0 && (
                      <div className="mt-5 border-t border-[var(--surface-border)] pt-5">
                        <h3 className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">设备管理</h3>
                        <div className="mt-3 divide-y tabular-nums divide-[var(--surface-border)] rounded-xl border border-[var(--surface-border)]">
                            <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.55fr)_minmax(0,11rem)] gap-4 bg-[var(--surface-muted)] px-4 py-2.5 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)] sm:grid">
                              <span>设备</span>
                              <span>最近活动</span>
                              <span>IP 地址</span>
                              <span>会话</span>
                              <span>操作</span>
                            </div>
                            {securityDevices.map((device) => (
                              <div key={device.id} className="grid grid-cols-2 items-start gap-x-4 gap-y-2 px-4 py-3 text-[length:var(--type-body)] sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.55fr)_minmax(0,11rem)] sm:items-center sm:gap-4">
                                <span className="min-w-0 break-words font-medium text-[var(--brand-color-text)]" title={device.name || undefined}><span className="mb-0.5 block text-[length:var(--type-card-meta)] font-normal text-[var(--brand-color-text-secondary)] sm:hidden">设备</span>{device.name || [device.browser, device.operatingSystem].filter(Boolean).join(' · ') || '未知设备'}</span>
                                <span className="min-w-0 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] break-words tabular-nums"><span className="mb-0.5 block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:hidden">最近活动</span>{formatDate(device.lastSeenAt)}</span>
                                <span className="min-w-0 break-words text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]"><span className="mb-0.5 block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:hidden">IP 地址</span>{device.ip || '未记录'}</span>
                                <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]"><span className="mb-0.5 block text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:hidden">会话</span><span className="tabular-nums">{device.sessionCount}</span></span>
                                <div className="col-span-2 flex flex-wrap items-center justify-end gap-1 sm:col-span-1 sm:justify-start">
                                  <span className="mr-1 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:hidden">操作</span>
                                  {editingDeviceId === device.id ? (
                                    <form onSubmit={(event) => { event.preventDefault(); if (!securityWorking) saveDeviceName(device); }} className="grid min-w-0 gap-2">
                                      <label className="sr-only" htmlFor={`device-name-${device.id}`}>设备名称</label>
                                      <input id={`device-name-${device.id}`} autoFocus value={deviceNameDraft} onChange={event => setDeviceNameDraft(event.target.value)} className={`min-h-[44px] w-full px-2 ${uiSurfaces.input}`} />
                                      <div className="flex flex-wrap gap-2">
                                        <LoadingButton type="submit" loading={securityWorking} loadingLabel="正在保存设备名称" className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>保存</LoadingButton>
                                        <button type="button" onClick={cancelRenameDevice} disabled={securityWorking} className={uiSurfaces.button}>取消</button>
                                      </div>
                                    </form>
                                  ) : (
                                    <>
                                      <button id={`rename-device-${device.id}`} type="button" onClick={() => beginRenameDevice(device)} disabled={securityWorking} className={uiSurfaces.button}>重命名</button>
                                      <button type="button" onClick={() => removeDevice(device)} disabled={securityWorking} className={`${uiSurfaces.buttonDanger} dark:text-red-200! hover:bg-[var(--brand-color-error-bg)]!`}>移除</button>
                                    </>
                                  )}
                                </div>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>

            </div>
          )}
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
      <MobileBottomNav />
      <SecurityStepUpDialog
        open={activeStepUp !== null}
        action={stepUpAction ?? 'passkey_add'}
        title={stepUpAction === 'passkey_delete' ? '确认身份后删除通行密钥' : stepUpAction === 'security_device_remove' ? '确认身份后移除设备' : stepUpAction === 'security_session_revoke' ? '确认身份后退出会话' : stepUpAction === 'mfa_disable' ? '确认身份后关闭双因素认证' : stepUpAction === 'recovery_codes' ? '确认身份后重新生成恢复码' : '确认身份后添加通行密钥'}
        description="修改安全设置前，需要再次确认身份。可使用验证器应用、手机短信或邮箱验证码。"
        onCancel={() => { if (activeStepUp) consumeStepUp(activeStepUp); }}
        onVerified={(grantToken) => {
          if (!activeStepUp || !consumeStepUp(activeStepUp)) return;
          void activeStepUp.perform(grantToken, () => liveVersion.current === activeStepUp.version);
        }}
      />
    </div>
  );
}
