'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import HarnessWorkspace from './HarnessWorkspace';
import { emptyWorkspace, type WorkspaceData } from './contracts';
import { loadWebsiteWorkspace } from './website-data';

function ConnectedWorkspace({ operatorName, identity }: { operatorName: string; identity: string }) {
  const [data, setData] = useState<WorkspaceData>(() => emptyWorkspace('loading'));
  const [revision, setRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(true);
  const [verifiedScope, setVerifiedScope] = useState('unverified');
  const refresh = useCallback(() => {
    // Never show a previous permission scope's amounts while revalidating access.
    setData(emptyWorkspace('loading'));
    setRefreshing(true);
    setRevision((value) => value + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void loadWebsiteWorkspace(fetch, controller.signal).then((next) => {
      if (!controller.signal.aborted) {
        setData(next);
        setVerifiedScope(JSON.stringify([...next.permissions].sort()));
      }
    }).catch(() => {
      if (!controller.signal.aborted) {
        setData(emptyWorkspace('error', '无法确认业务数据或当前访问权限，请刷新或重新登录。'));
        setVerifiedScope('unverified:' + revision);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setRefreshing(false);
    });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);
  return <HarnessWorkspace scopeKey={identity + ':' + verifiedScope} data={data} operatorName={operatorName} onRefresh={refresh} refreshing={refreshing} />;
}

export default function WebsiteHarnessWorkspace() {
  const { data: session, status } = useSession();
  const user = session?.user;
  if (status === 'loading') return <HarnessWorkspace scopeKey="unverified" data={emptyWorkspace('loading')} refreshing />;
  if (status !== 'authenticated' || user?.role !== 'admin' || !user.id) {
    return <HarnessWorkspace scopeKey="unverified" data={emptyWorkspace('unavailable', '请使用有权限的管理员账号登录。')} />;
  }
  // Unmount old data, drafts and messages on identity or authentication changes.
  // Browser history/localStorage never become an authoritative conversation store.
  const identity = JSON.stringify([user.id, user.sessionId, user.authLevel, user.mfaVerifiedAt]);
  return <ConnectedWorkspace key={identity} identity={identity} operatorName={user.name || '管理员'} />;
}
