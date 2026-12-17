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

export function userErrorMessage(response: { status: number; error?: unknown; data?: UsersApiError | null }, fallback: string) {
  if (response.status === 409 && response.data?.code === 'ORGANIZATION_LEADER_DEACTIVATION_BLOCKED') {
    return ADMIN_USER_DELETE_ERRORS.owner;
  }
  return adminErrorMessage(response.error, { status: response.status, fallback });
}
