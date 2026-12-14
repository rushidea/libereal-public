import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

export function PointsTable({ label, columns, loading, empty, children }: {
  label: string;
  columns: readonly string[];
  loading?: boolean;
  empty?: boolean;
  children: ReactNode;
}) {
  return (
    <div role="region" aria-label={label} tabIndex={0} aria-busy={loading}
      className={`dv-admin-scroll overflow-x-auto rounded-lg ${uiSurfaces.panel} ${uiSurfaces.focusRing}`}>
      <table className="w-full text-sm tabular-nums">
        <thead className={uiSurfaces.toolbar}>
          <tr>{columns.map((column) => <th key={column} scope="col" className={`whitespace-nowrap p-3 text-left font-medium ${uiSurfaces.titleText}`}>{column}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[var(--brand-color-hairline)] [&_td]:p-3">
          {loading || empty
            ? <tr><td colSpan={columns.length} className={uiSurfaces.textSecondary}>{loading ? '正在加载…' : '没有匹配记录。'}</td></tr>
            : children}
        </tbody>
      </table>
    </div>
  );
}
