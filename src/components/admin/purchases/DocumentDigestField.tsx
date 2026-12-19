'use client';

import { useEffect, useRef, useState } from 'react';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function DocumentDigestField({ label, name, value, onChange, required }: {
  label: string;
  name?: string;
  value?: string;
  onChange?: (value: string) => void;
  required?: boolean;
}) {
  const [digest, setDigest] = useState('');
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const request = useRef(0);
  const onDigest = useRef(onChange);
  useEffect(() => { onDigest.current = onChange; }, [onChange]);

  function update(newDigest: string) {
    setDigest(newDigest);
    onDigest.current?.(newDigest);
  }

  return <div className="grid gap-1.5 text-xs">
    <label className={`grid gap-1 ${uiSurfaces.textSecondary}`}>
      {label}
      <input className={`${uiSurfaces.input} ${workbenchControl} min-w-0 rounded-[var(--brand-border-radius)] px-3 py-2 font-mono text-sm`} name={name}
        required={required} maxLength={64} pattern="[a-fA-F0-9]{64}" value={value ?? digest}
        onChange={event => { request.current += 1; setReading(false); setError(''); update(event.target.value); }}/>
    </label>
    <label className={`grid gap-1 ${uiSurfaces.textSecondary}`}>
      从手头文件生成{label}
      <input type="file" className={`block max-w-full cursor-pointer rounded-[var(--brand-border-radius)] border border-[var(--surface-border)] bg-[var(--brand-color-bg-subtle)] px-2.5 py-2 text-xs ${uiSurfaces.text} file:mr-2.5 file:rounded file:border file:border-[var(--surface-border)] file:bg-[var(--brand-color-bg-container)] file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-[var(--brand-color-text-interactive)]`} onChange={async event => {
        const selected = event.currentTarget.files?.[0];
        if (!selected) return;
        const id = ++request.current;
        setError('');
        update('');
        setReading(true);
        try {
          const hash = await crypto.subtle.digest('SHA-256', await selected.arrayBuffer());
          if (id === request.current) update(Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join(''));
        } catch {
          if (id === request.current) setError('暂时无法读取文件，请重新选取文件或使用档案中已有的摘要。');
        } finally {
          if (id === request.current) setReading(false);
        }
      }}/>
    </label>
    {reading && <span role="status" className="text-[var(--brand-color-info-text)]">正在核对文件…</span>}
    {error && <span role="alert" className="text-[var(--brand-color-error-text)]">{error}</span>}
  </div>;
}
