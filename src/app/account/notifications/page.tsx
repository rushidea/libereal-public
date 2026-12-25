'use client';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Check, CheckCheck, Package, FileText, Truck, ExternalLink } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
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

const TYPE_CONFIG: Record<string, { icon: React.ComponentType<{ className?: string }>; label: string }> = {
  'quote_received': { icon: FileText, label: '报价通知' },
  'order_created': { icon: Package, label: '订单生成' },
  'order_status_changed': { icon: Truck, label: '状态更新' },
  'shipping_notification': { icon: Truck, label: '物流通知' },
  'inquiry_received': { icon: Bell, label: '新询价' },
  'public_announcement': { icon: Bell, label: '公共通知' },
  'default': { icon: Bell, label: '通知' },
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
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-4 pb-24 sm:px-6 sm:py-8 lg:pb-8">
        <div className="hidden sm:block">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '我的账户', href: '/account' },
            { label: '消息通知' }
          ]} />
        </div>

        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <AccountSidebar activeKey="notifications" />
          <div className="min-w-0 flex-1">
            <header className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[var(--brand-color-border)] pb-4 pt-1">
              <div>
                <h1 className="libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">消息通知</h1>
                <p className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">查看您的所有报价、订单与物流动态</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] p-0.5" role="group" aria-label="消息筛选">
                  {[
                    { key: 'all', label: '全部', count: 0 },
                    { key: 'unread', label: '未读', count: unreadCount },
                  ].map(f => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setFilter(f.key as 'all' | 'unread')}
                      aria-pressed={filter === f.key}
                      className={`inline-flex min-h-[44px] min-w-[64px] items-center justify-center gap-1.5 rounded-brand px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${
                        filter === f.key
                          ? `${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`
                          : `${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
                      } ${uiSurfaces.focusRing}`}
                    >
                      {f.label}
                      {f.count > 0 && (
                        <span className="text-[length:var(--type-card-meta)] tabular-nums">
                          {f.count}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                {unreadCount > 0 && (
                  <LoadingButton onClick={markAllAsRead} loading={marking} className={`shrink-0 ${uiSurfaces.buttonSecondary}`}>
                    <span className="inline-flex items-center gap-1.5"><CheckCheck className="size-4" />全部已读</span>
                  </LoadingButton>
                )}
              </div>
            </header>

            {filtered.length === 0 ? (
              <EmptyState title={filter === 'unread' ? '暂无未读消息' : '暂无消息'} icon={<Bell />} className={`rounded-brand-lg ${uiSurfaces.panel}`} />
            ) : (
              <div className={`${uiSurfaces.panel} divide-y divide-[var(--brand-color-border)] overflow-hidden rounded-brand-lg`}>
                {filtered.map(notif => {
                  const cfg = TYPE_CONFIG[notif.type] || TYPE_CONFIG['default'];
                  const Icon = cfg.icon;

                  return (
                    <div
                      key={notif.id}
                      className={`flex items-start gap-3.5 px-4 py-4 sm:px-5 ${notif.isRead ? '' : 'bg-[var(--surface-muted)]/40'}`}
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]">
                        <Icon className="h-4 w-4" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                          {!notif.isRead && <StatusDot label="未读" tone="success" className="shrink-0" />}
                          <span>{cfg.label}</span>
                          <span aria-hidden="true">·</span>
                          <RelativeTime value={notif.createdAt} />
                          {notif.requiresAck && <StatusDot label={notif.acknowledgedAt ? '已确认' : '需确认'} tone={notif.acknowledgedAt ? 'success' : 'warning'} />}
                        </div>
                        <p className="mt-1 text-[length:var(--type-body)] font-medium text-[var(--brand-color-text)]">
                          {notif.title}
                        </p>
                        <InquiryIdText
                          as="p"
                          text={notif.content}
                          className="mt-1 text-[length:var(--type-card-body)] leading-relaxed text-[var(--brand-color-text-secondary)]"
                        />
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {notif.linkUrl && (
                          <Link
                            href={notif.linkUrl}
                            className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2.5 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                          >
                            查看详情 <ExternalLink className="h-3 w-3" />
                          </Link>
                        )}
                        {!notif.isRead && (
                          <button
                            type="button"
                            onClick={() => markAsRead(notif.id)}
                            className={`grid size-[44px] shrink-0 place-items-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] text-[var(--brand-color-text-secondary)] transition-colors hover:border-[var(--brand-color-primary)] hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.focusRing}`}
                            aria-label="标记为已读"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>

      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
