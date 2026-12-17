import { ADMIN_USER_DELETE_ERRORS } from '@/data/admin-user-delete';
import { adminErrorMessage } from '@/components/admin/workbench';

type UsersApiError = { error?: unknown; code?: string };

export async function usersJson<T extends object>(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...init });
  const data = await response.json().catch(() => null) as (T & UsersApiError) | null;
  return { ok: response.ok && data !== null, status: response.status, error: data?.error, data };
}

export function userMutation<T extends object = Record<string, unknown>>(
  url: string, method: 'POST' | 'PATCH', body: object, stepUpToken?: string,
) {
  return usersJson<T>(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(stepUpToken ? { 'x-step-up-token': stepUpToken } : {}),
    },
    body: JSON.stringify({ ...body, ...(stepUpToken ? { stepUpToken } : {}) }),
  });
}

export const userStatusActionConfigs = {
  approve: { title: '通过账号审核？', message: '账号审核已通过。', body: { approvalStatus: 'approved' } },
  pending: { title: '将账号设为待审核？', message: '账号已设为待审核。', body: { approvalStatus: 'pending' } },
  reject: { title: '拒绝账号审核？', message: '账号审核已拒绝。', body: { approvalStatus: 'rejected' } },
  freeze: { title: '冻结账户？', description: '暂停折扣价格、下单和询价功能。', message: '账户已临时冻结。', body: { isFrozen: true } },
  unfreeze: { title: '解除账户冻结？', message: '账户冻结已解除。', body: { isFrozen: false } },
  blacklist: { title: '限制账户？', message: '账户限制已生效。', body: { isBlacklisted: true } },
  unblacklist: { title: '解除账户限制？', message: '账户限制已解除。', body: { isBlacklisted: false } },
  deactivate: {
    title: '停用账户？', description: '停用会阻止登录并撤销现有会话。订单、积分、授信和审计记录会保留。',
    message: '账户已停用。', body: { deactivated: true },
  },
  reactivate: { title: '重新启用账户？', message: '账户已重新启用。', body: { deactivated: false } },
} as const satisfies Record<string, {
  title: string; description?: string; confirmLabel?: string; message: string; body: object;
}>;

export type UserStatusActionKey = keyof typeof userStatusActionConfigs;

export function userErrorMessage(response: { status: number; error?: unknown; data?: UsersApiError | null }, fallback: string) {
  if (response.status === 409 && response.data?.code === 'ORGANIZATION_LEADER_DEACTIVATION_BLOCKED') {
    return ADMIN_USER_DELETE_ERRORS.owner;
  }
  return adminErrorMessage(response.error, { status: response.status, fallback });
}
