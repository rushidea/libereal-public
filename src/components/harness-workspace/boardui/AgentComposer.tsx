'use client';
/*! Adapted from BoardUI's MIT-licensed agent-chat/agent-composer.tsx.
 * Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI).
 * Source c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89.
 * Full license: public/licenses/BoardUI-MIT.txt.
 * Host transport, multiline Chinese IME support, no demo attachment/model menu. */
import { ArrowUp, Square } from 'lucide-react';
import { useId, useRef, type FormEvent, type KeyboardEvent } from 'react';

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
  const composing = useRef(false);
  const allowed = canSend && !busy && !locked && value.trim().length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (allowed && !composing.current) onSubmit();
  };
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !composing.current && allowed) {
      event.preventDefault();
      onSubmit();
    }
  };
  return (
    <div className="hw-composer">
      <form onSubmit={submit} className="hw-composer-form">
        <label className="hw-sr-only" htmlFor={inputId}>和主管交流</label>
        <textarea id={inputId} rows={3} value={value} maxLength={8000}
          onChange={(event) => onValueChange(event.target.value)} onKeyDown={keyDown}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          readOnly={locked} placeholder="聊聊业务，或安排下一步工作…" aria-describedby={inputId + '-status'} />
        <div className="hw-composer-controls">
          <span>Enter 发送 · Shift + Enter 换行</span>
          {busy && onStop
            ? <button type="button" className="hw-send" onClick={onStop} aria-label="停止生成"><Square size={16} aria-hidden="true" /></button>
            : <button type="submit" className="hw-send" disabled={!allowed} aria-label="发送消息"><ArrowUp size={19} aria-hidden="true" /></button>}
        </div>
      </form>
      <p id={inputId + '-status'} className="hw-composer-status">{status}</p>
    </div>
  );
}
