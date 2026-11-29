/* Adapted from BoardUI components/application/agent-chat/agent-composer.tsx.
 * MIT · Copyright (c) 2026 Mertcan Dundar Esmergul. Original 52px pill, 8px
 * padding, 36px controls and loader. Host-controlled transport; IME-safe multiline. */
'use client';

import { RiArrowUpLine, RiStopFill } from '@remixicon/react';
import { useEffect, useId, useRef, type FormEvent, type KeyboardEvent } from 'react';
import { ComposerLoader } from '../composer-loader/composer-loader';
import { cx } from '../../utils/cx';

export type AgentComposerProps = {
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  busy: boolean;
  canSend: boolean;
  locked?: boolean;
  status: string;
};
export function AgentComposer({ value, onValueChange, onSubmit, onStop, busy, canSend, locked = false, status }: AgentComposerProps) {
  const inputId = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const allowed = canSend && !busy && !locked && value.trim().length > 0;
  useEffect(() => {
    if (input.current) { input.current.style.height = '20px'; input.current.style.height = Math.min(120, Math.max(20, input.current.scrollHeight)) + 'px'; }
  }, [value]);
  const submit = (event: FormEvent) => { event.preventDefault(); if (allowed && !composing.current) onSubmit(); };
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !composing.current && allowed) {
      event.preventDefault(); onSubmit();
    }
  };
  return <div className="flex w-full flex-col gap-2.5">
    <ComposerLoader active={busy} radius={26}>
      <form onSubmit={submit} className={cx('flex min-h-[52px] w-full items-end gap-2.5 rounded-[26px] p-2 focus-within:ring-2 focus-within:ring-border-focus-ring', busy ? 'bg-transparent' : 'bg-background-primary-default shadow-xs')}>
        <label className="sr-only" htmlFor={inputId}>和主管交流</label>
        <textarea id={inputId} ref={input} rows={1} value={value} maxLength={8000} readOnly={locked}
          onChange={(event) => onValueChange(event.target.value)} onKeyDown={keyDown}
          onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
          placeholder="和主管讨论业务，或安排下一步…" aria-describedby={inputId + '-status'}
          className="my-2 ms-3 min-h-5 min-w-0 flex-1 resize-none bg-transparent text-body-regular text-text-primary caret-text-primary outline-none placeholder:text-text-tertiary" />
        {busy && onStop ? <button type="button" onClick={onStop} aria-label="停止生成"
          className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-background-secondary-default text-foreground-icon-secondary transition-colors hover:bg-background-secondary-hover"><RiStopFill className="size-5" aria-hidden /></button>
          : <button type="submit" disabled={!allowed} aria-label="发送消息"
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-button-primary text-white outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-border-focus-ring disabled:cursor-not-allowed disabled:opacity-40"><RiArrowUpLine className="size-5" aria-hidden /></button>}
      </form>
    </ComposerLoader>
    <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-caption-1-regular text-text-tertiary"><p id={inputId + '-status'}>{status}</p><span>Enter 发送 · Shift + Enter 换行</span></div>
  </div>;
}
