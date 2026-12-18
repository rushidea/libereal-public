'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatBadgeCount } from '@/lib/design-vocabulary';
import type { PublicSupportConversationDto, PublicSupportMessageDto } from '@/lib/support-chat';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface NativeSupportWidgetProps {
  viewingProduct?: string | null;
  entryPath?: string | null;
}

type ActiveTab = 'home' | 'chat';

const POLL_INTERVAL_MS = 2_500;
const WELCOME_TEXT = '您好！我是 LIBEREAL 智能客服，可以帮您查询官网商品货号、规格、货期、目录参考价及下单付款说明。';

function ChatIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
      <path
        d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7A2.5 2.5 0 0 1 16.5 16H10l-4 3.5V16H7.5A2.5 2.5 0 0 1 5 13.5v-7Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HomeIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
      <path
        d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HeadsetIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={className}>
      <path
        d="M4.5 11.5V10a5.5 5.5 0 1 1 11 0v1.5M4.5 11.5A1.5 1.5 0 0 0 3 13v1.5A1.5 1.5 0 0 0 4.5 16h1v-4.5h-1Zm11 0h-1V16h1a1.5 1.5 0 0 0 1.5-1.5V13a1.5 1.5 0 0 0-1.5-1.5ZM10 16v1a1.5 1.5 0 0 0 1.5 1.5H13"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ExpandIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      {expanded ? (
        <path
          d="M8 4.5v3.5H4.5M12 15.5V12h3.5M8 8 4 4m8 8 4 4"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M12.5 4H16v3.5M7.5 16H4v-3.5M16 4l-4.5 4.5M4 16l4.5-4.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      <path d="M4 6h12M4 10h12M4 14h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function SendArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      <path
        d="M3.5 10.2 16 4l-3.8 12-2.6-4.2-6.1-1.6Zm6.1 1.6L16 4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BotAvatar() {
  return (
    <span
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-interactive)]"
    >
      <ChatIcon className="h-3.5 w-3.5" />
    </span>
  );
}

function mergeMessages(prev: PublicSupportMessageDto[], incoming: PublicSupportMessageDto[]) {
  if (incoming.length === 0) return prev;
  const seen = new Set(prev.map(item => item.id));
  const appended = incoming.filter(item => !seen.has(item.id));
  return appended.length > 0 ? [...prev, ...appended] : prev;
}

/** 1:1 Knocket-style storefront customer support widget backed by `/api/support/*` & Feishu topic bridge. */
export default function NativeSupportWidget({ viewingProduct, entryPath }: NativeSupportWidgetProps) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [conversation, setConversation] = useState<PublicSupportConversationDto | null>(null);
  const [messages, setMessages] = useState<PublicSupportMessageDto[]>([]);
  const [aiOnline, setAiOnline] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [handoffPending, setHandoffPending] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const tempSeqRef = useRef(0);
  const openRef = useRef(open);
  const activeTabRef = useRef(activeTab);
  const lastIdRef = useRef<string | null>(null);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    lastIdRef.current = messages.at(-1)?.id ?? null;
  }, [messages]);

  useEffect(() => {
    if (!open || activeTab !== 'chat') return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, activeTab, messages, sending]);

  useEffect(() => {
    if (open && activeTab === 'chat') {
      inputRef.current?.focus();
    }
  }, [open, activeTab]);

  const starterPrompts = useMemo(
    () => [
      viewingProduct ? `查询 ${viewingProduct} 的货期与参考价` : '查询同仁 L267 货期与参考价',
      '请问你们官网下单支持哪些付款方式？',
      '发货时间与开票怎么安排？',
    ],
    [viewingProduct],
  );

  const fetchSession = useCallback(async (incremental: boolean) => {
    try {
      const afterId = incremental ? lastIdRef.current : null;
      const query = afterId ? `?afterId=${encodeURIComponent(afterId)}` : '';
      const res = await fetch(`/api/support/session${query}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        aiOnline?: boolean;
        conversation?: PublicSupportConversationDto | null;
        messages?: PublicSupportMessageDto[];
      };
      if (!data.ok) return;
      if (typeof data.aiOnline === 'boolean') setAiOnline(data.aiOnline);
      setConversation(data.conversation ?? null);

      const incoming = data.messages ?? [];
      if (!incremental) {
        setMessages(incoming);
        return;
      }
      if (incoming.length > 0) {
        setMessages(prev => mergeMessages(prev, incoming));
        if (!openRef.current || activeTabRef.current !== 'chat') {
          const newHumanReplies = incoming.filter(m => m.senderType === 'human').length;
          if (newHumanReplies > 0) {
            setUnreadCount(prev => prev + newHumanReplies);
          }
        }
      }
    } catch {
      // Transient polling errors do not disrupt active visitor input.
    }
  }, []);

  // Initial load on mount so active human conversations restore across page navigation.
  useEffect(() => {
    void fetchSession(false);
  }, [fetchSession]);

  const isHumanMode = conversation?.status === 'human_requested' || conversation?.status === 'human_active';
  const shouldPoll = (open && activeTab === 'chat') || isHumanMode;

  useEffect(() => {
    if (!shouldPoll) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetchSession(Boolean(lastIdRef.current));
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [shouldPoll, fetchSession]);

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    setOpen(true);
    setActiveTab('chat');
    setUnreadCount(0);
    setMenuOpen(false);
    setErrorBanner(null);
    setDraft('');

    tempSeqRef.current += 1;
    const tempId = `temp-visitor-${tempSeqRef.current}`;
    const optimisticMsg: PublicSupportMessageDto = {
      id: tempId,
      senderType: 'visitor',
      senderLabel: null,
      content: text,
      suggestHandoff: false,
      createdAt: '',
    };
    setMessages(prev => [...prev, optimisticMsg]);
    setSending(true);

    try {
      const res = await fetch('/api/support/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: text,
          viewingProduct: viewingProduct ?? null,
          entryPath: entryPath ?? null,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        conversation?: PublicSupportConversationDto;
        userMessage?: PublicSupportMessageDto;
        replyMessage?: PublicSupportMessageDto | null;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.userMessage) {
        setMessages(prev => prev.filter(item => item.id !== tempId));
        setErrorBanner(data?.error || '发送失败，请稍后重试或点击「联系人工客服」。');
        setDraft(text);
        return;
      }

      if (data.conversation) setConversation(data.conversation);
      setMessages(prev => {
        const replaced = prev.map(item => (item.id === tempId ? data.userMessage! : item));
        return data.replyMessage ? mergeMessages(replaced, [data.replyMessage]) : replaced;
      });
    } catch {
      setMessages(prev => prev.filter(item => item.id !== tempId));
      setErrorBanner('网络连接异常，请稍后重试或直接联系 support@libereal.cn。');
      setDraft(text);
    } finally {
      setSending(false);
    }
  };

  const requestHandoff = async () => {
    if (handoffPending) return;
    setOpen(true);
    setActiveTab('chat');
    setMenuOpen(false);
    setErrorBanner(null);
    setHandoffPending(true);

    try {
      const res = await fetch('/api/support/handoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          viewingProduct: viewingProduct ?? null,
          entryPath: entryPath ?? null,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        conversation?: PublicSupportConversationDto;
        systemMessage?: PublicSupportMessageDto | null;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        setErrorBanner(data?.error || '转接人工失败，您可直接发邮件至 support@libereal.cn。');
        return;
      }
      if (data.conversation) setConversation(data.conversation);
      if (data.systemMessage) {
        setMessages(prev => mergeMessages(prev, [data.systemMessage!]));
      }
    } catch {
      setErrorBanner('网络异常，暂时无法发起人工转接，请发送邮件至 support@libereal.cn。');
    } finally {
      setHandoffPending(false);
    }
  };

  const resetConversation = async (action: 'new' | 'resume_ai') => {
    setMenuOpen(false);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/support/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        conversation?: PublicSupportConversationDto | null;
        systemMessage?: PublicSupportMessageDto | null;
      } | null;
      if (!res.ok || !data?.ok) return;
      if (action === 'new') {
        setConversation(null);
        setMessages([]);
        setActiveTab('chat');
        return;
      }
      setConversation(data.conversation ?? null);
      if (data.systemMessage) {
        setMessages(prev => mergeMessages(prev, [data.systemMessage!]));
      }
    } catch {
      // Non-fatal UI action; keep current state.
    }
  };

  const unreadBadge = formatBadgeCount(open && activeTab === 'chat' ? 0 : unreadCount);

  if (!open) {
    return (
      <div
        data-native-support-widget="true"
        className="fixed bottom-[calc(80px+env(safe-area-inset-bottom,0px))] right-5 z-40 lg:bottom-5"
      >
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            if (activeTab === 'chat') setUnreadCount(0);
          }}
          aria-label="打开在线客服"
          className={`relative flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] shadow-lg transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100 ${uiSurfaces.focusRing}`}
        >
          <ChatIcon className="h-6 w-6" />
          {unreadBadge && (
            <span className="absolute -right-1 -top-1 inline-flex min-w-[20px] items-center justify-center rounded-full bg-[var(--brand-color-error)] px-1.5 py-0.5 text-[11px] font-medium leading-none tabular-nums text-[var(--brand-color-primary-text)] shadow">
              {unreadBadge}
            </span>
          )}
        </button>
      </div>
    );
  }

  const headerTitle = isHumanMode ? 'LIBEREAL 人工客服' : 'LIBEREAL 智能客服';
  const statusText = conversation?.status === 'human_active'
    ? '专员在线接待'
    : conversation?.status === 'human_requested'
      ? '已转人工等待接入'
      : aiOnline
        ? '在线'
        : '随时留资转人工';

  return (
    <div
      data-native-support-widget="true"
      className={`fixed bottom-[calc(80px+env(safe-area-inset-bottom,0px))] right-3 sm:right-5 z-40 lg:bottom-5 flex flex-col overflow-hidden rounded-2xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-elevated)] text-[var(--brand-color-text)] shadow-2xl ${
        expanded
          ? 'h-[min(720px,calc(100dvh-100px))] w-[calc(100vw-24px)] max-w-[520px]'
          : 'h-[min(600px,calc(100dvh-100px))] w-[calc(100vw-24px)] max-w-[380px]'
      }`}
      role="dialog"
      aria-label={headerTitle}
    >
      {/* Knocket-style Brand Green Top Header */}
      <header className="relative flex items-center justify-between gap-2 bg-[var(--brand-color-primary)] px-4 py-3 text-[var(--brand-color-primary-text)]">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-[15px] font-medium leading-[1.25] tracking-[-0.01em] text-[var(--brand-color-primary-text)]">
            {headerTitle}
          </h2>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-normal opacity-95">
            <span className="h-2 w-2 rounded-full bg-[var(--brand-color-primary-bg)]" aria-hidden="true" />
            <span>{statusText}</span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setExpanded(prev => !prev)}
            aria-label={expanded ? '还原窗口大小' : '放大客服窗口'}
            className={`inline-flex min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center rounded-lg text-[var(--brand-color-primary-text)] transition hover:bg-white/15 ${uiSurfaces.focusRing}`}
          >
            <ExpandIcon expanded={expanded} />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen(prev => !prev)}
              aria-label="客服菜单"
              aria-expanded={menuOpen}
              className={`inline-flex min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center rounded-lg text-[var(--brand-color-primary-text)] transition hover:bg-white/15 ${uiSurfaces.focusRing}`}
            >
              <MenuIcon />
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-10 mt-1.5 w-44 rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-elevated)] p-1 text-[var(--brand-color-text)] shadow-xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void resetConversation('new')}
                  className={`flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-[12px] font-normal hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                >
                  新建对话
                </button>
                {isHumanMode && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void resetConversation('resume_ai')}
                    className={`flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-[12px] font-normal hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                  >
                    恢复智能客服
                  </button>
                )}
                <a
                  role="menuitem"
                  href="mailto:support@libereal.cn"
                  className={`flex min-h-[40px] w-full items-center rounded-lg px-3 text-[12px] font-normal text-[var(--brand-color-text-interactive)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                >
                  邮件联系我们
                </a>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setOpen(false);
            }}
            aria-label="关闭客服窗口"
            className={`inline-flex min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] items-center justify-center rounded-lg text-[18px] font-normal leading-none text-[var(--brand-color-primary-text)] transition hover:bg-white/15 ${uiSurfaces.focusRing}`}
          >
            ×
          </button>
        </div>
      </header>

      {/* Main Content: Home Tab or Chat Tab */}
      {activeTab === 'home' ? (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto bg-[var(--brand-color-bg-container)] p-4">
          <div className="rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4">
            <p className="text-[14px] font-medium leading-[1.3] text-[var(--brand-color-text)]">
              您好，请问有什么可以帮您？
            </p>
            <p className="mt-1.5 text-[12px] font-normal leading-[1.55] text-[var(--brand-color-text-secondary)]">
              可随时咨询科研产品货号、规格、预计货期、目录参考价，或直接转接人工客服专员。
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center justify-center rounded-lg bg-[var(--brand-color-primary)] px-4 text-[12px] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] ${uiSurfaces.focusRing}`}
              >
                开始在线咨询
              </button>
              <button
                type="button"
                onClick={() => void requestHandoff()}
                disabled={handoffPending}
                className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--brand-color-border-strong)] bg-[var(--brand-color-bg-elevated)] px-3.5 text-[12px] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
              >
                <HeadsetIcon />
                <span>联系人工客服</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-medium text-[var(--brand-color-text-secondary)]">常见咨询</p>
            {starterPrompts.map(prompt => (
              <button
                key={prompt}
                type="button"
                onClick={() => void sendMessage(prompt)}
                className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 text-left text-[12px] font-normal text-[var(--brand-color-text)] transition hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
              >
                <span className="line-clamp-2">{prompt}</span>
                <span aria-hidden="true" className="shrink-0 text-[var(--brand-color-text-interactive)]">→</span>
              </button>
            ))}
          </div>

          <div className="mt-auto pt-2 text-[11px] text-[var(--brand-color-text-secondary)]">
            客服邮箱：{' '}
            <a
              href="mailto:support@libereal.cn"
              className="text-[var(--brand-color-text-interactive)] underline-offset-2 hover:underline"
            >
              support@libereal.cn
            </a>
          </div>
        </div>
      ) : (
        <>
          {/* Chat Thread */}
          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto bg-[var(--brand-color-bg-container)] px-3.5 py-3.5">
            {/* Initial Assistant Greeting */}
            <div className="flex items-start gap-2">
              <BotAvatar />
              <div className="max-w-[82%] rounded-2xl rounded-bl-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 text-[13px] font-normal leading-[1.6] text-[var(--brand-color-text)]">
                {WELCOME_TEXT}
              </div>
            </div>

            {messages.length === 0 && !sending && (
              <div className="flex flex-wrap gap-1.5 pl-9">
                {starterPrompts.map(prompt => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className={`min-h-[36px] rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-2.5 py-1.5 text-left text-[11px] font-normal text-[var(--brand-color-text)] transition hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            {messages.map(msg => {
              if (msg.senderType === 'system') {
                return (
                  <div key={msg.id} className="flex justify-center px-2">
                    <div className="rounded-full border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3 py-1 text-center text-[11px] font-normal text-[var(--brand-color-text-secondary)]">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              if (msg.senderType === 'visitor') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-[var(--brand-color-primary)] px-3.5 py-2.5 text-[13px] font-normal leading-[1.6] text-[var(--brand-color-primary-text)] whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex items-start gap-2">
                  <BotAvatar />
                  <div className="flex max-w-[82%] flex-col items-start">
                    {msg.senderType === 'human' && (
                      <span className="mb-1 text-[11px] font-medium text-[var(--brand-color-text-interactive)]">
                        {msg.senderLabel || '人工客服专员'}
                      </span>
                    )}
                    <div className="rounded-2xl rounded-bl-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 text-[13px] font-normal leading-[1.6] text-[var(--brand-color-text)] whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>
                    {msg.suggestHandoff && !isHumanMode && (
                      <button
                        type="button"
                        onClick={() => void requestHandoff()}
                        disabled={handoffPending}
                        className={`mt-1.5 inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--brand-color-border-strong)] bg-[var(--brand-color-bg-elevated)] px-3 text-[11px] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                      >
                        <HeadsetIcon />
                        <span>立即转人工处理</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && !isHumanMode && (
              <div className="flex items-start gap-2">
                <BotAvatar />
                <div className="rounded-2xl rounded-bl-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2 text-[12px] font-normal text-[var(--brand-color-text-secondary)]">
                  正在查询官网信息…
                </div>
              </div>
            )}
          </div>

          {errorBanner && (
            <div className="border-t border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3.5 py-1.5 text-[11px] text-[var(--brand-color-error-text)]">
              {errorBanner}
            </div>
          )}

          {/* Knocket-style Action Strip Above Input */}
          <div className="flex items-center justify-between gap-2 bg-[var(--brand-color-bg-container)] px-3.5 pb-1.5 pt-1">
            {isHumanMode ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-[var(--brand-color-text-interactive)]">
                  <HeadsetIcon />
                  <span>已接入人工客服 · 专员将在飞书同步回复</span>
                </span>
                <button
                  type="button"
                  onClick={() => void resetConversation('resume_ai')}
                  className={`inline-flex min-h-[28px] shrink-0 items-center rounded-md px-2 text-[11px] font-normal text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                >
                  恢复智能客服
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void requestHandoff()}
                disabled={handoffPending}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[var(--brand-color-border-strong)] bg-[var(--brand-color-bg-elevated)] px-3 text-[12px] font-normal text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--brand-color-bg-hover)] active:scale-[0.975] motion-reduce:transition-none ${uiSurfaces.focusRing}`}
              >
                <HeadsetIcon />
                <span>{handoffPending ? '正在转接…' : '联系人工客服'}</span>
              </button>
            )}
          </div>

          {/* Rounded Input Composer */}
          <form
            onSubmit={event => {
              event.preventDefault();
              void sendMessage(draft);
            }}
            className="px-3.5 pb-2.5"
          >
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-input)] p-1.5 shadow-sm">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={event => setDraft(event.target.value)}
                maxLength={2000}
                disabled={sending && !isHumanMode}
                placeholder="输入你的信息……"
                aria-label="输入咨询内容"
                className="min-h-[36px] min-w-0 flex-1 bg-transparent px-2.5 text-[13px] font-normal text-[var(--brand-color-text)] placeholder:text-[var(--brand-color-text-placeholder-readable)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={(sending && !isHumanMode) || !draft.trim()}
                aria-label="发送消息"
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45 active:scale-[0.975] motion-reduce:transition-none ${uiSurfaces.focusRing}`}
              >
                <SendArrowIcon />
              </button>
            </div>
          </form>
        </>
      )}

      {/* Knocket-style Bottom Two-Tab Navigation (Zero Watermark) */}
      <nav
        aria-label="客服窗口导航"
        className="grid grid-cols-2 gap-2 border-t border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3 py-2"
      >
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          aria-label="首页"
          aria-pressed={activeTab === 'home'}
          className={`flex min-h-[40px] items-center justify-center rounded-xl transition ${
            activeTab === 'home'
              ? 'bg-[var(--brand-color-bg-hover)] text-[var(--brand-color-text-interactive)]'
              : 'text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)]'
          } ${uiSurfaces.focusRing}`}
        >
          <HomeIcon />
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('chat');
            setUnreadCount(0);
          }}
          aria-label="对话"
          aria-pressed={activeTab === 'chat'}
          className={`flex min-h-[40px] items-center justify-center rounded-xl transition ${
            activeTab === 'chat'
              ? 'bg-[var(--brand-color-bg-hover)] text-[var(--brand-color-text-interactive)]'
              : 'text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-bg-hover)]'
          } ${uiSurfaces.focusRing}`}
        >
          <ChatIcon className="h-5 w-5" />
        </button>
      </nav>
    </div>
  );
}
