'use client';

import { useEffect, useState } from 'react';

export type PricingPermissionsState = {
  canWrite: boolean;
  permissionsLoaded: boolean;
};

export function usePricingPermissions(): PricingPermissionsState {
  const [canWrite, setCanWrite] = useState(true);
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/access?view=current', { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data && Array.isArray(data.permissions)) {
          setCanWrite(data.permissions.includes('pricing.write'));
        }
        setPermissionsLoaded(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPermissionsLoaded(true);
      });
    return () => controller.abort();
  }, []);

  return { canWrite, permissionsLoaded };
}

export function stepUpHeaders(grantToken?: string): Record<string, string> {
  return grantToken ? { 'X-Step-Up-Token': grantToken } : {};
}

export function formatFoldLabel(raw: number | string | null | undefined): string {
  if (raw === '' || raw === null || raw === undefined) return '—';
  const rate = typeof raw === 'number' ? raw : Number.parseFloat(raw);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 2) return '—';
  return `${(rate * 10).toFixed(1).replace(/\.0$/, '')}折`;
}
