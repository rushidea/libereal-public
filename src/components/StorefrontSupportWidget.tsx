'use client';

import { useEffect, useRef, useState } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type SupportChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggestHandoff?: boolean;
  isWelcome?: boolean;
  isError?: boolean;
  mailtoFallback?: boolean;
};

export interface StorefrontSupportWidgetProps {
  viewingProduct?: string | null;
  knocketAvailable: boolean;
  onOpenHumanChat: () => boolean;
}

const WELCOME_MESSAGE: SupportChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content: '您好，我可以帮您查询官网公开商品货号、规格、参考价、货期以及下单付款与开票说明。',
  isWelcome: true,
};

const MAX_HISTORY_TURNS = 10;

function ChatBubbleIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="h-4 w-4 shrink-0"
    >
      <path
        d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v5A2.5 2.5 0 0 1 13.5 13H9l-3.5 3v-3H6.5A2.5 2.5 0 0 1 4 10.5v-5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Restrained storefront AI support widget backed by same-origin `/api/support/chat` with Knocket human handoff. */
export default function StorefrontSupportWidget({
  viewingProduct,
  knocketAvailable,
  onOpenHumanChat,
}: StorefrontSupportWidgetProps) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<SupportChatMessage[]>([WELCOME_MESSAGE]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const hasVisitorTurn = messages.some(message => message.role === 'user');
  const starterPrompts = [
    viewingProduct ? `查询 ${viewingProduct} 的货期与参考价` : '查询同仁 L267 货期与参考价',
    '官网下单支持哪些付款方式？',
    '发货时间与开票怎么安排？',
  ];

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [open, messages, sending]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);

  const handleHandoff = () => {
    const opened = knocketAvailable && onOpenHumanChat();
    if (opened) {
      setOpen(false);
      return;
    }
    setMessages(prev => [
      ...prev,
      {
        id: `handoff-${Date.now()}`,
        role: 'assistant',
        content: '人工客服窗口暂未就绪，您可直接发送邮件至 support@libereal.cn，我们会尽快与您联系。',
        mailtoFallback: true,
      },
    ]);
  };

  const sendPrompt = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    const userMsg: SupportChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setDraft('');
    setSending(true);

    const historyPayload = nextMessages
      .filter(item => !item.isWelcome && !item.isError && !item.mailtoFallback)
      .slice(-MAX_HISTORY_TURNS)
      .map(item => ({ role: item.role, content: item.content }));

    try {
      const response = await fetch('/api/support/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: historyPayload }),
      });
      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; replyText?: string; suggestHandoff?: boolean; error?: string }
        | null;

      if (!response.ok || !data?.ok || !data.replyText) {
        setMessages(prev => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: data?.error || '抱歉，当前智能客服暂时无法响应，请稍后重试或点击「转人工」联系客服专员。',
            suggestHandoff: true,
            isError: true,
          },
        ]);
        return;
      }

      setMessages(prev => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: data.replyText!,
          suggestHandoff: Boolean(data.suggestHandoff),
        },
      ]);
    } catch {
      setMessages(prev => [
        ...prev,
        {
          id: `net-${Date.now()}`,
          role: 'assistant',
          content: '网络连接异常，暂时无法获取官网解答，您可重试或点击下方「联系人工客服」。',
          suggestHandoff: true,
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="打开在线客服"
        className={`fixed bottom-5 right-5 z-40 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--brand-color-primary)] px-4 py-2.5 text-[13px] font-medium text-[var(--brand-color-primary-text)] shadow-lg transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100 ${uiSurfaces.focusRing}`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-color-primary-text)] opacity-90" aria-hidden="true" />
        <ChatBubbleIcon />
        <span>在线客服</span>
      </button>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="LIBEREAL 智能客服"
      className="fixed bottom-5 right-3 sm:right-5 z-40 flex h-[min(560px,calc(100dvh-96px))] w-[calc(100vw-24px)] max-w-[380px] flex-col overflow-hidden rounded-2xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-elevated)] text-[var(--brand-color-text)] shadow-2xl"
    >
      <header className="flex items-center justify-between gap-2 border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-primary)]" aria-hidden="true" />
            <h2 className="truncate text-[14px] font-medium leading-[1.3] tracking-[-0.01em] text-[var(--brand-color-text)]">
              LIBEREAL 智能客服
            </h2>
          </div>
          <p className="mt-0.5 truncate text-[11px] font-normal text-[var(--brand-color-text-secondary)]">
            官网商品与常见问题实时解答
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleHandoff}
            className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-lg border border-[var(--brand-color-border-strong)] bg-[var(--brand-color-bg-elevated)] px-3 text-[12px] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--brand-color-bg-hover)] active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100 ${uiSurfaces.focusRing}`}
          >
            转人工
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="关闭客服窗口"
            className={`inline-flex min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] items-center justify-center rounded-lg text-[16px] font-normal text-[var(--brand-color-text-secondary)] transition hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
          >
            ×
          </button>
        </div>
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
        {messages.map(msg => {
          const isUser = msg.role === 'user';
          return (
            <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
              <div
                className={
                  isUser
                    ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--brand-color-primary)] px-3.5 py-2.5 text-[13px] font-normal leading-[1.6] text-[var(--brand-color-primary-text)] whitespace-pre-wrap break-words'
                    : msg.isError
                      ? 'max-w-[90%] rounded-2xl rounded-bl-sm border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3.5 py-2.5 text-[13px] font-normal leading-[1.6] text-[var(--brand-color-error-text)] whitespace-pre-wrap break-words'
                      : 'max-w-[90%] rounded-2xl rounded-bl-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 text-[13px] font-normal leading-[1.6] text-[var(--brand-color-text)] whitespace-pre-wrap break-words'
                }
              >
                {msg.content}
              </div>

              {msg.suggestHandoff && (
                <button
                  type="button"
                  onClick={handleHandoff}
                  className={`mt-1.5 inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-lg border border-[var(--brand-color-border-strong)] bg-[var(--brand-color-bg-elevated)] px-3 text-[12px] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
                >
                  联系人工客服
                </button>
              )}

              {msg.mailtoFallback && (
                <a
                  href="mailto:support@libereal.cn"
                  className={`mt-1.5 inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-lg border border-[var(--brand-color-border-strong)] bg-[var(--brand-color-bg-elevated)] px-3 text-[12px] font-medium text-[var(--brand-color-text-interactive)] underline-offset-2 hover:underline ${uiSurfaces.focusRing}`}
                >
                  发送邮件至 support@libereal.cn
                </a>
              )}
            </div>
          );
        })}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 text-[12px] font-normal text-[var(--brand-color-text-secondary)]">
              正在查询官网信息…
            </div>
          </div>
        )}

        {!hasVisitorTurn && !sending && (
          <div className="flex flex-wrap gap-2 pt-1">
            {starterPrompts.map(prompt => (
              <button
                key={prompt}
                type="button"
                onClick={() => void sendPrompt(prompt)}
                className={`min-h-[44px] sm:min-h-[36px] rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3 py-1.5 text-left text-[12px] font-normal leading-[1.4] text-[var(--brand-color-text)] transition hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={event => {
          event.preventDefault();
          void sendPrompt(draft);
        }}
        className="flex items-center gap-2 border-t border-[var(--brand-color-border)] bg-[var(--brand-color-bg-elevated)] px-3 py-2.5"
      >
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={event => setDraft(event.target.value)}
          maxLength={1000}
          disabled={sending}
          placeholder="输入货号、品牌或常见问题…"
          aria-label="输入咨询内容"
          className={`min-h-[44px] min-w-0 flex-1 rounded-xl border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-input)] px-3 text-[13px] font-normal text-[var(--brand-color-text)] placeholder:text-[var(--brand-color-text-placeholder-readable)] ${uiSurfaces.focusRing}`}
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-[var(--brand-color-primary)] px-4 text-[12px] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.975] motion-reduce:transition-none motion-reduce:active:scale-100 ${uiSurfaces.focusRing}`}
        >
          发送
        </button>
      </form>
    </div>
  );
}
