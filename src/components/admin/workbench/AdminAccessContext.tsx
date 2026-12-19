'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AdminPermissionKey } from '@/lib/admin-permissions';

export type AdminAccessRole = { id: string; key: string; name: string };
export type AdminMfaPolicyStatus = { required?: boolean; satisfied?: boolean };

export type AdminAccessValue = {
  permissions: Set<string>;
  permissionList: string[];
  roles: AdminAccessRole[];
  mfaPolicy: AdminMfaPolicyStatus | null;
  mfaRequired: boolean;
  isSuperAdmin: boolean;
  loading: boolean;
  loaded: boolean;
  ok: boolean;
  error: string;
  can: (permission: AdminPermissionKey | string) => boolean;
  canAny: (list: ReadonlyArray<AdminPermissionKey | string>) => boolean;
  reload: () => Promise<void>;
};

type CurrentAccessPayload = {
  permissions?: unknown;
  roles?: unknown;
  mfaPolicy?: AdminMfaPolicyStatus | null;
};

const EMPTY_PERMISSIONS = new Set<string>();
const EMPTY_ROLES: AdminAccessRole[] = [];
const EMPTY_PERMISSION_LIST: string[] = [];

const AdminAccessContext = createContext<AdminAccessValue | null>(null);

function normalizeRoles(raw: unknown): AdminAccessRole[] {
  if (!Array.isArray(raw)) return EMPTY_ROLES;
  return raw.filter((item): item is AdminAccessRole => (
    typeof item === 'object' && item !== null
    && typeof (item as AdminAccessRole).id === 'string'
    && typeof (item as AdminAccessRole).key === 'string'
    && typeof (item as AdminAccessRole).name === 'string'
  ));
}

function useStandaloneAdminAccess(enabled: boolean): AdminAccessValue {
  const [permissionList, setPermissionList] = useState<string[]>(EMPTY_PERMISSION_LIST);
  const [roles, setRoles] = useState<AdminAccessRole[]>(EMPTY_ROLES);
  const [mfaPolicy, setMfaPolicy] = useState<AdminMfaPolicyStatus | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [loaded, setLoaded] = useState(false);
  const [ok, setOk] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(true);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  const reload = useCallback(async () => {
    if (!enabled) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    try {
      const response = await fetch('/api/admin/access?view=current', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!mounted.current || controller.signal.aborted) return;
      if (!response.ok) {
        setOk(false);
        setPermissionList(EMPTY_PERMISSION_LIST);
        setRoles(EMPTY_ROLES);
        setMfaPolicy(null);
        setError(response.status === 401 ? '请重新登录后再试。' : response.status === 403 ? '当前账号权限不足。' : '无法读取管理员权限。');
        return;
      }
      const data = (await response.json()) as CurrentAccessPayload;
      if (!mounted.current || controller.signal.aborted) return;
      const list = Array.isArray(data?.permissions)
        ? data.permissions.filter((p): p is string => typeof p === 'string')
        : EMPTY_PERMISSION_LIST;
      setPermissionList(list);
      setRoles(normalizeRoles(data?.roles));
      setMfaPolicy(data?.mfaPolicy ?? null);
      setOk(true);
      setError('');
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || !mounted.current) return;
      setOk(false);
      setPermissionList(EMPTY_PERMISSION_LIST);
      setRoles(EMPTY_ROLES);
      setMfaPolicy(null);
      setError('权限校验加载失败，请刷新重试。');
    } finally {
      if (mounted.current && !controller.signal.aborted) {
        setLoading(false);
        setLoaded(true);
      }
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void reload();
    });
    return () => {
      active = false;
    };
  }, [enabled, reload]);

  const permissions = useMemo(
    () => (permissionList.length > 0 ? new Set(permissionList) : EMPTY_PERMISSIONS),
    [permissionList],
  );
  const can = useCallback((permission: AdminPermissionKey | string) => permissions.has(permission), [permissions]);
  const canAny = useCallback(
    (list: ReadonlyArray<AdminPermissionKey | string>) => list.some((p) => permissions.has(p)),
    [permissions],
  );
  const mfaRequired = Boolean(mfaPolicy?.required && !mfaPolicy.satisfied);
  const isSuperAdmin = useMemo(() => roles.some((role) => role.key === 'super_admin'), [roles]);

  return useMemo(() => ({
    permissions,
    permissionList,
    roles,
    mfaPolicy,
    mfaRequired,
    isSuperAdmin,
    loading,
    loaded,
    ok,
    error,
    can,
    canAny,
    reload,
  }), [permissions, permissionList, roles, mfaPolicy, mfaRequired, isSuperAdmin, loading, loaded, ok, error, can, canAny, reload]);
}

export function AdminAccessProvider({ children }: { children: React.ReactNode }) {
  const value = useStandaloneAdminAccess(true);
  return <AdminAccessContext.Provider value={value}>{children}</AdminAccessContext.Provider>;
}

export function useAdminAccess(): AdminAccessValue {
  const ctx = useContext(AdminAccessContext);
  const fallback = useStandaloneAdminAccess(ctx === null);
  return ctx ?? fallback;
}
