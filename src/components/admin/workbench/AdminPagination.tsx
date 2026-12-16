'use client';

import { useState } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { workbenchControl } from './workbench-styles';

export type AdminPaginationProps = {
  /** One-based server page. */
  page: number;
  pageSize: number;
  total: number;
  pageSizeOptions?: readonly number[];
  onPageChange: (page: number) => void;
  /** Update the page size and reset to the given first page in a single request. */
  onPageSizeChange: (pageSize: number, page: 1) => void;
  disabled?: boolean;
};

const defaultPageSizes = [20, 50, 100];
const formatCount = (count: number) => count.toLocaleString('zh-CN');

export function AdminPagination({
  page,
  pageSize,
  total,
  pageSizeOptions = defaultPageSizes,
  onPageChange,
  onPageSizeChange,
  disabled = false,
}: AdminPaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.max(1, Math.min(page, totalPages));
  const start = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const end = Math.min(total, current * pageSize);
  const sizes = Array.from(new Set([pageSize, ...pageSizeOptions])).sort((a, b) => a - b);
  const [jump, setJump] = useState({ current, pageSize, text: String(current) });

  if (jump.current !== current || jump.pageSize !== pageSize) {
    setJump({ current, pageSize, text: String(current) });
  }

  function goToPage() {
    const text = jump.text.trim();
    const target = /^\d+$/.test(text) ? Math.min(totalPages, Math.max(1, Number(text))) : current;
    setJump({ current, pageSize, text: String(target) });
    if (target !== current) onPageChange(target);
  }

  const buttonClass = `${uiSurfaces.button} ${workbenchControl}`;
  const inputClass = `px-2 py-1 ${uiSurfaces.input} ${workbenchControl}`;

  return (
    <nav aria-label="分页" className={`flex flex-wrap items-center justify-between gap-3 rounded-[var(--brand-border-radius-lg)] p-3 text-sm tabular-nums ${uiSurfaces.toolbar}`}>
      <p role="status" className={uiSurfaces.textSecondary}>
        共 {formatCount(total)} 条，第 {formatCount(start)}-{formatCount(end)} 条
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`inline-flex items-center gap-2 ${uiSurfaces.textSecondary}`}>
          每页条数
          <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value), 1)} disabled={disabled} className={inputClass}>
            {sizes.map((size) => <option key={size} value={size}>{formatCount(size)}</option>)}
          </select>
        </label>
        <button type="button" className={buttonClass} onClick={() => onPageChange(current - 1)} disabled={disabled || current === 1}>
          上一页
        </button>
        <button type="button" className={buttonClass} onClick={() => onPageChange(current + 1)} disabled={disabled || current === totalPages}>
          下一页
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <label className={`inline-flex items-center gap-2 ${uiSurfaces.textSecondary}`}>
            页码
            <input
              type="text"
              inputMode="numeric"
              enterKeyHint="go"
              value={jump.text}
              onChange={(event) => setJump({ current, pageSize, text: event.target.value })}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                goToPage();
              }}
              disabled={disabled || totalPages === 1}
              className={`w-16 text-center ${inputClass}`}
            />
          </label>
          <span className={uiSurfaces.textSecondary}>共 {formatCount(totalPages)} 页</span>
          <button type="button" className={buttonClass} onClick={goToPage} disabled={disabled || totalPages === 1}>
            跳转
          </button>
        </div>
      </div>
    </nav>
  );
}
