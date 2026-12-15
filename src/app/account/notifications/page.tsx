'use client';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Check, CheckCheck, Package, FileText, Truck, ExternalLink } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { useCustomerNotifications, useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import { AccountRecordLoading } from '@/components/account/AccountRecordState';
import { EmptyState, LoadingButton, RelativeTime, StatusDot } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';

import Breadcrumb from '@/components/Breadcrumb';
import { InquiryIdText } from '@/components/InquiryIdDisplay';

type Notification = {
  id: string;
  type: string;
  title: string;
  content: string;
  isRead: boolean;
  linkUrl?: string;
  metadata?: string;
  createdAt: string;
  scope?: string;
  requiresAck?: boolean;
  acknowledgedAt?: string | null;
};

const TYPE_CONFIG: Record<string, { icon: React.ComponentType<{ className?: string }>; color: string; label: string }> = {
  'quote_received': { icon: FileText, color: 'bg-brand-50 text-[var(--brand-color-text-interactive)]', label: '报价通知' },
  'order_created': { icon: Package, color: 'bg-blue-50 text-blue-600', label: '订单生成' },
  'order_status_changed': { icon: Truck, color: 'bg-purple-50 text-purple-600', label: '状态更新' },
  'shipping_notification': { icon: Truck, color: 'bg-amber-50 text-amber-600', label: '物流通知' },
  'inquiry_received': { icon: Bell, color: 'bg-amber-50 text-amber-600', label: '新询价' },
  'public_announcement': { icon: Bell, color: 'bg-emerald-50 text-[var(--brand-color-text-interactive)]', label: '公共通知' },
  'default': { icon: Bell, color: 'bg-gray-50 text-[var(--brand-color-text-secondary)]', label: '通知' },
};

export default function NotificationsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const { markIdsRead, markAllRead, unreadByModule } = useCustomerNotifications();
  useMarkNotificationModuleRead('notifications');
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [marking, setMarking] = useState(false);
  const previousNotificationUnread = useRef(unreadByModule.notifications);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/login?callbackUrl=/account/notifications');
    }
  }, [status, router]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch('/api/notifications', { signal }).then(response => response.json()).then(data => {
      if (!signal.aborted) setNotifications(data.notifications || []);
    }).catch(() => {}).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [status, session?.user?.id]);

  useEffect(() => {
    const previousCount = previousNotificationUnread.current;
    previousNotificationUnread.current = unreadByModule.notifications;
    if (status !== 'authenticated' || previousCount <= 0 || unreadByModule.notifications !== 0) return;
    fetch('/api/notifications').then((response) => response.json()).then((data) => {
      setNotifications(data.notifications || []);
    }).catch(() => undefined);
  }, [status, unreadByModule.notifications]);

  async function markAsRead(id: string) {
    await markIdsRead([id]);
    setNotifications(prev =>
      prev.map(n => n.id === id ? { ...n, isRead: true } : n)
    );
  }

  async function markAllAsRead() {
    setMarking(true);
    try {
      await markAllRead();
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    } finally {
      setMarking(false);
    }
  }

  if (status === 'loading' || loading) return <AccountRecordLoading message="正在读取消息…" />;

  if (!session) return null;

  const filtered = filter === 'unread'
    ? notifications.filter(n => !n.isRead)
    : notifications;
  const unreadCount = notifications.filter(n => !n.isRead).length;

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex-1 max-w-6xl mx-auto w-full px-4 pb-8">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '我的账户', href: '/account' },
          { label: '消息中心' }
        ]} />

        <div className={`mb-4 rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Bell className="text-[var(--brand-color-text-interactive)]" size={22} />
              <div>
              <h1 className="text-[length:var(--type-section)] font-medium text-[var(--brand-color-text)] libereal-heading-balance">消息中心</h1>
              <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">查看您的所有消息</p>
              </div>
            </div>
            {unreadCount > 0 && (
              <LoadingButton onClick={markAllAsRead} loading={marking} className={uiSurfaces.buttonSecondary}>
                <span className="inline-flex items-center gap-1"><CheckCheck className="size-4" />全部已读</span>
              </LoadingButton>
            )}
          </div>
        </div>
        <div className="flex gap-2 mb-4">
          {[
            { key: 'all', label: '全部', count: 0 },
            { key: 'unread', label: '未读', count: unreadCount },
          ].map(f => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key as 'all' | 'unread')}
              aria-pressed={filter === f.key}
              className={`px-4 py-2 rounded-full text-[length:var(--type-body)] font-medium transition-colors flex items-center gap-1.5 ${
 filter === f.key
  ? `${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`
 : uiSurfaces.button
 } min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}
            >
              {f.label}
              {f.count > 0 && (
                <span className="tabular-nums text-[length:var(--type-meta)]">
                  {f.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <EmptyState title={filter === 'unread' ? '暂无未读消息' : '暂无消息'} icon={<Bell />} className={`rounded-brand-lg ${uiSurfaces.panel}`} />
        ) : (
          <div className="space-y-3">
            {filtered.map(notif => {
              const cfg = TYPE_CONFIG[notif.type] || TYPE_CONFIG['default'];
              const Icon = cfg.icon;

              return (
                <div
                  key={notif.id}
                  className={`rounded-brand-lg ${notif.isRead ? uiSurfaces.panel : uiSurfaces.panelStrong}`}
                >
                  <div className="p-4 flex items-start gap-3">
                    <div className={`size-10 shrink-0 ${uiSurfaces.iconTile}`}>
                      <Icon className="w-5 h-5" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className={`text-[length:var(--type-body)] font-medium ${notif.isRead ? 'text-[var(--brand-color-text)]' : 'text-[var(--brand-color-text)]'}`}>
                            {notif.title}
                            {notif.requiresAck && <StatusDot label={notif.acknowledgedAt ? '已确认' : '需确认'} tone={notif.acknowledgedAt ? 'success' : 'warning'} className="ml-2" />}
                          </p>
                          <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">{cfg.label} · <RelativeTime value={notif.createdAt} /></p>
                        </div>
                        {!notif.isRead && (
                          <StatusDot label="未读" tone="info" className="shrink-0" />
                        )}
                      </div>
                      <InquiryIdText
                        as="p"
                        text={notif.content}
                        className={`mt-1 text-[length:var(--type-body)] leading-relaxed ${notif.isRead ? 'text-[var(--brand-color-text)]' : 'text-[var(--brand-color-text)]'}`}
                      />
                      {notif.linkUrl && (
                        <Link
                          href={notif.linkUrl}
                          className="inline-flex items-center gap-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-interactive)] hover:text-[var(--brand-color-text-interactive-hover)] dark:hover:text-brand-400 mt-2 font-medium min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]"
                        >
                          查看详情 <ExternalLink className="w-3 h-3" />
                        </Link>
                      )}
                    </div>

                    {!notif.isRead && (
                      <button
                        onClick={() => markAsRead(notif.id)}
                        className={`grid size-[44px] shrink-0 place-items-center ${uiSurfaces.buttonGhost} ${uiSurfaces.focusRing}`}
                        aria-label="标记为已读"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
