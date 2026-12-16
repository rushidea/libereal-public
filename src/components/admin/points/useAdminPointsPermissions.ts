'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { pointsRequest } from './points-workbench-requests';

export interface AdminPointsPermissions {
  loading: boolean;
  canRead: boolean;
  canWrite: boolean;
  canReadCustomers: boolean;
  denyCustomerRead: () => void;
}

export const AdminPointsPermissionsContext = createContext<AdminPointsPermissions | null>(null);
const initial = { loading: true, canRead: false, canWrite: false, canReadCustomers: false };

export function useAdminPointsPermissions(): AdminPointsPermissions {
  const inherited = useContext(AdminPointsPermissionsContext);
  const [permissions, setPermissions] = useState(initial);
  const [customerDenied, setCustomerDenied] = useState(false);
  const request = useRef<ReturnType<typeof pointsRequest<{ permissions?: string[] }>> | null>(null);
  const denyCustomerRead = useCallback(() => setCustomerDenied(true), []);

  useEffect(() => {
    if (inherited) return;
    let subscribed = true;
    request.current ??= pointsRequest<{ permissions?: string[] }>('/api/admin/access?view=current');
    void request.current.then(({ ok, data }) => {
      if (!subscribed) return;
      const keys = Array.isArray(data?.permissions) ? data.permissions : null;
      setPermissions({
        loading: false,
        canRead: ok && (keys?.includes('points.read') ?? true),
        canWrite: ok && (keys?.includes('points.write') ?? true),
        canReadCustomers: ok && (keys?.includes('customers.read') ?? true),
      });
    }).catch(() => {
      if (subscribed) setPermissions({ ...initial, loading: false });
    });
    return () => { subscribed = false; };
  }, [inherited]);

  return inherited ?? { ...permissions, canReadCustomers: permissions.canReadCustomers && !customerDenied, denyCustomerRead };
}
