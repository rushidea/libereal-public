'use client';

import { RiArrowRightUpLine, RiChat3Line, RiInformationLine, RiInbox2Line } from '@remixicon/react';
import type { ReactNode } from 'react';
import { Chip } from '@/components/boardui/base/badges/chip';
import { ButtonLink } from '@/components/boardui/base/buttons/button';
import { IconButton } from '@/components/boardui/base/buttons/icon-button';
import { Skeleton } from '@/components/boardui/base/skeleton/skeleton';
import { cx } from '@/components/boardui/utils/cx';
import { businessHref, type BusinessReference, type Resource, type Tone } from './contracts';

export const yuan = (value: number | null | undefined) => value == null ? null : new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 2 }).format(value);
export const quantity = (value: number | null | undefined) => value == null ? null : value.toLocaleString('zh-CN');
export const when = (value: string, withTime = false) => new Date(value).toLocaleString('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
});
const chipColor = { neutral: 'neutral', violet: 'blue', green: 'lime', amber: 'yellow', red: 'rose' } as const;
export function Status({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  return <Chip variant="caption" color={chipColor[tone]}>{children}</Chip>;
}
export function Panel({ title, subtitle, action, children, className }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cx('flex min-w-0 flex-col rounded-2xl bg-background-secondary-default p-4', className)}>
    <header className="mb-4 flex items-start justify-between gap-3"><div><h2 className="text-body-medium text-text-primary">{title}</h2>{subtitle && <p className="mt-1 text-caption-1-regular text-text-tertiary">{subtitle}</p>}</div>{action}</header>{children}
  </section>;
}
export function Empty({ title, children, error = false }: { title: string; children?: ReactNode; error?: boolean }) {
  const Icon = error ? RiInformationLine : RiInbox2Line;
  return <div className="flex w-full flex-col items-center gap-2 px-4 py-6 text-center" role={error ? 'alert' : undefined}>
    <Icon className={cx('mb-1 size-6', error ? 'text-status-rose-text' : 'text-foreground-icon-secondary')} aria-hidden />
    <h3 className="text-body-medium text-text-secondary">{title}</h3>
    {children && <p className="max-w-sm text-body-2-regular text-text-tertiary">{children}</p>}
  </div>;
}
export function ResourceView<T>({ resource, emptyTitle, children }: { resource: Resource<T>; emptyTitle: string; children: (data: T) => ReactNode }) {
  if (resource.state === 'ready') return <>{children(resource.data)}</>;
  if (resource.state === 'loading') return <div className="flex flex-col gap-3 p-4" role="status" aria-label="正在读取业务数据">
    <Skeleton className="h-5 w-36" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" />
    <span className="text-caption-1-regular text-text-tertiary">正在读取业务数据</span>
  </div>;
  return <Empty title={resource.state === 'error' ? '暂时无法读取' : emptyTitle} error={resource.state === 'error'}>{resource.message}</Empty>;
}
export function BusinessLink({ reference, children, className }: { reference: BusinessReference; children?: ReactNode; className?: string }) {
  const href = businessHref(reference.href);
  return href ? <a className={cx('rounded-sm text-body-medium text-text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-border-focus-ring', className)} href={href}>{children ?? reference.label}</a> : <span>{children ?? reference.label}</span>;
}
export function AskButton({ reference, onAsk }: { reference: BusinessReference; onAsk: (reference: BusinessReference) => void }) {
  return <IconButton size="small" icon={RiChat3Line} aria-label={'询问主管：' + reference.label} onClick={() => onAsk(reference)} />;
}
export function BusinessAction({ href, children }: { href: string; children: ReactNode }) {
  const path = businessHref(href);
  return path ? <ButtonLink variant="secondary" size="small" href={path} trailingIcon={RiArrowRightUpLine}>{children}</ButtonLink> : null;
}
