'use client';

import { RiArrowRightUpLine, RiCloseLine, RiFileTextLine, RiChat3Line } from '@remixicon/react';
import { useEffect, useRef, useState } from 'react';
import { AgentComposer } from '@/components/boardui/application/agent-chat/agent-composer';
import { AgentThinking } from '@/components/boardui/application/agent-thinking/agent-thinking';
import { Avatar } from '@/components/boardui/base/avatar/avatar';
import { StatusDot } from '@/components/boardui/base/badges/status-dot';
import { Button } from '@/components/boardui/base/buttons/button';
import { IconButton } from '@/components/boardui/base/buttons/icon-button';
import { ScrollFade, useScrollFade } from '@/components/boardui/foundations/scroll-fade/scroll-fade';
import { cx } from '@/components/boardui/utils/cx';
import type { BusinessReference, ConversationActions, ConversationState, SendOutcome, SendRequest } from './contracts';
import { BusinessLink, when } from './primitives';

type ChatProps = {
  conversation: ConversationState;
  actions?: ConversationActions;
  draft: string;
  setDraft: (value: string) => void;
  reference: BusinessReference | null;
  clearReference: () => void;
  pending: SendRequest | null;
  setPending: (request: SendRequest | null) => void;
  preview: boolean;
  visible: boolean;
};

/** One mounted instance across all views. The parent only resets it when the
 * verified identity/permission scope or authoritative thread changes. */
export function ConversationPanel({ conversation, actions, draft, setDraft, reference, clearReference, pending, setPending, preview, visible }: ChatProps) {
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const sendingRef = useRef(false);
  const alive = useRef(true);
  const log = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const fade = useScrollFade();
  const busy = conversation.busy || sending;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (visible && nearBottom.current && log.current) log.current.scrollTop = log.current.scrollHeight; }, [conversation.messages, busy, visible]);
  async function send(reconcile = false) {
    if (sendingRef.current || !actions || !conversation.available || !conversation.threadId || conversation.busy) return;
    if (pending && !reconcile || reconcile && (!pending || !actions.reconcile) || !reconcile && !draft.trim()) return;
    const request: SendRequest = pending ?? { clientMessageId: crypto.randomUUID(), threadId: conversation.threadId, text: draft.trim(), reference };
    sendingRef.current = true; setSending(true); setPending(request); setNotice('');
    let outcome: SendOutcome;
    try { outcome = reconcile ? await actions.reconcile!(request) : await actions.send(request); }
    catch { outcome = { state: 'unknown', message: '消息发送结果尚未确认，请先核对原会话。' }; }
    if (!alive.current) return;
    if (outcome.state === 'accepted') {
      setPending(null); setDraft(''); clearReference(); setNotice('消息已受理，回复会显示在当前会话中。');
    } else if (outcome.state === 'unknown') {
      setPending(request); setNotice(outcome.message);
    } else {
      setPending(null); setNotice(outcome.message);
    }
    sendingRef.current = false; setSending(false);
  }
  const connected = conversation.available && Boolean(conversation.threadId) && Boolean(actions);
  return <section className="harness-chat flex min-w-0 flex-col overflow-hidden rounded-3xl bg-background-secondary-default" aria-label="主管对话">
    <header className="flex shrink-0 items-center gap-3 border-b border-separator-border px-5 py-4">
      <Avatar initials="L" size="lg" color="blue" />
      <div className="flex flex-1 flex-col gap-0.5"><h2 className="text-body-medium text-text-primary">Libereal 主管</h2>
        <p className="flex items-center gap-1.5 text-caption-1-regular text-text-tertiary"><StatusDot color={connected ? 'green' : 'yellow'} />{preview ? '示例对话' : connected ? '当前会话已连接' : '会话待连接'}</p>
      </div>
      <span className="hidden text-caption-1-regular text-text-tertiary sm:block">讨论 · 跟进 · 汇报</span>
    </header>
    <div className="relative min-h-0 flex-1"><div ref={log} className="h-full overflow-y-auto overscroll-contain px-4 py-6 sm:px-6" role="log" aria-label="主管消息记录" aria-live="polite"
      onScroll={(event) => { fade.onScroll(event); if (log.current) nearBottom.current = log.current.scrollHeight - log.current.scrollTop - log.current.clientHeight < 80; }}>
      <div className="mx-auto flex max-w-[768px] flex-col gap-5">
        {conversation.messages.length === 0 && <div className="flex flex-col items-center gap-3 py-12 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-background-primary-default shadow-xs"><RiChat3Line className="size-6 text-foreground-icon-secondary" aria-hidden /></span>
          <h3 className="mt-2 text-title-2-medium text-text-primary">今天，先处理哪件事？</h3>
          <p className="max-w-sm text-body-regular text-text-secondary">和主管讨论业务重点、核对进展，或安排下一步工作。</p>
          <div className="mt-4 flex w-full max-w-md flex-col gap-2">{['今天有哪些业务需要我关注？', '哪些订单需要优先跟进？', '帮我梳理本周的业务重点。'].map((prompt) => <Button key={prompt} variant="secondary" trailingIcon={RiArrowRightUpLine} className="justify-between" disabled={busy || Boolean(pending)} onClick={() => setDraft(prompt)}>{prompt}</Button>)}</div>
        </div>}
        {conversation.messages.map((message) => <article key={message.id} className={cx('flex min-w-0 flex-col gap-2', message.role === 'user' ? 'ms-auto max-w-[85%] items-end' : 'w-full items-start')}>
          <div className="flex items-center gap-2 text-caption-1-regular text-text-tertiary"><span>{message.role === 'assistant' ? '主管' : '你'}</span><time dateTime={message.createdAt}>{when(message.createdAt, true)}</time></div>
          <p className={cx('whitespace-pre-wrap break-words text-body-regular leading-6 text-text-primary', message.role === 'user' ? 'rounded-2xl bg-background-primary-default px-4 py-3 shadow-xs' : 'py-1')}>{message.text}</p>
          {message.references?.length ? <div className="flex flex-wrap gap-2">{message.references.map((item) => <BusinessLink key={item.id} reference={item}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-button-default bg-background-primary-default px-2.5 py-1.5 text-body-2-medium"><RiFileTextLine className="size-4 text-foreground-icon-secondary" aria-hidden />{item.label}<RiArrowRightUpLine className="size-3.5" aria-hidden /></BusinessLink>)}</div> : null}
        </article>)}
        {conversation.busy && <div role="status"><AgentThinking label="主管正在处理…" /></div>}
      </div>
    </div><ScrollFade progress={fade.progress} surfaceClassName="from-background-secondary-default" /></div>
    <div className="mx-auto flex w-full max-w-[820px] shrink-0 flex-col gap-2.5 px-4 pt-2 pb-4 sm:px-6">
      {!connected && <p className="rounded-xl border border-separator-border px-3 py-2 text-body-2-regular text-text-secondary">{conversation.reason ?? '主管对话尚未接通，当前无法发送。'}</p>}
      {reference && <div className="flex items-center gap-2 rounded-xl bg-background-primary-default px-3 py-2 text-body-2-medium text-text-secondary"><RiFileTextLine className="size-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1 truncate">讨论：{reference.label}</span><IconButton size="small" icon={RiCloseLine} disabled={busy || Boolean(pending)} onClick={clearReference} aria-label="移除关联业务" /></div>}
      {notice && <p className="px-2 text-body-2-regular text-text-secondary" role="status">{notice}</p>}
      {pending && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-status-yellow-background px-3 py-2 text-status-yellow-text"><div><p className="text-body-2-medium">原消息结果待确认，请勿重复发送。</p><p className="break-all text-caption-1-regular">消息编号：{pending.clientMessageId}</p></div>{actions?.reconcile && <Button variant="secondary" size="small" disabled={busy} onClick={() => void send(true)}>核对原消息</Button>}</div>}
      <AgentComposer value={draft} onValueChange={setDraft} onSubmit={() => void send()} onStop={actions?.stop}
        busy={busy} canSend={connected} locked={busy || Boolean(pending)}
        status={preview ? '交互示例 · 不连接模型或执行业务' : connected ? '请结合原业务记录核对回复与结果。' : '当前草稿尚未发送。'} />
    </div>
  </section>;
}
