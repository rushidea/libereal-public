'use client';

import Link from 'next/link';
import { useCallback, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { InquiryIdDisplay } from '@/components/InquiryIdDisplay';
import { DetailSkeleton, ListSkeleton, TableSkeleton } from '@/components/Skeleton';
import { ConfirmDialog, type ConfirmDialogProps } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { useOptionalToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';

type LoadingShape = 'list' | 'detail' | 'table';

const skeletons = { list: ListSkeleton, detail: DetailSkeleton, table: TableSkeleton };

export function AccountInquiryId({ className = '', size, ...props }: ComponentProps<typeof InquiryIdDisplay>) {
  const typeClass = size === 'compact'
    ? '[&>span]:text-[length:var(--type-meta)] [&>button[data-inquiry-id-toggle]]:text-[length:var(--type-meta)]'
    : '[&>span]:text-[length:var(--type-body)] [&>button[data-inquiry-id-toggle]]:text-[length:var(--type-body)]';

  return (
    <InquiryIdDisplay
      {...props}
      size={size}
      className={`max-lg:flex-wrap max-lg:[&>button]:min-h-[44px] max-lg:[&>button]:min-w-[44px] max-lg:[&>button]:mt-0 max-lg:[&>button]:items-center [&>button[data-inquiry-id-toggle]>span]:whitespace-normal [&>button[data-inquiry-id-toggle]>span]:break-all ${typeClass} ${className}`}
    />
  );
}

export function AccountRecordLoading({
  shape = 'list',
  inline = false,
  message = '加载中…',
}: {
  shape?: LoadingShape;
  inline?: boolean;
  message?: string;
} = {}) {
  const Skeleton = skeletons[shape];
  const content = (
    <section aria-busy="true" className={`min-w-0 rounded-brand-lg p-4 sm:p-6 ${uiSurfaces.panel}`}>
      <p role="status" className="sr-only">{message}</p>
      <Skeleton />
    </section>
  );

  if (inline) return content;
  return (
    <div className={`min-h-screen px-4 pb-12 pt-6 ${uiSurfaces.servicePage}`}>
      <div className="mx-auto max-w-6xl">{content}</div>
    </div>
  );
}

export function AccountRecordState({
  message,
  onRetry,
  back,
}: {
  message: string;
  onRetry?: () => void;
  back?: { href: string; label: string };
}) {
  return (
    <section className={`grid justify-items-center gap-4 rounded-brand-lg p-6 text-center ${uiSurfaces.panel}`}>
      <div role={onRetry ? 'alert' : 'status'}>
        <EmptyState title={message} className="py-0!" />
      </div>
      {onRetry && <button type="button" onClick={onRetry} className={`min-h-[44px] text-[length:var(--type-button)] ${uiSurfaces.button} ${uiSurfaces.focusRing}`}>重试</button>}
      {back && <Link href={back.href} className={`inline-flex min-h-[44px] items-center rounded-brand underline underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}>{back.label}</Link>}
    </section>
  );
}

type NoticeType = 'error' | 'info' | 'success';

export function useAccountNotice() {
  const showToast = useOptionalToast()?.show;
  const [value, setValue] = useState<{ text: string; type: NoticeType } | null>(null);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const showNotice = useCallback((text: string, type: NoticeType = 'error') => {
    if (!active.current) return;
    setValue({ text, type });
    showToast?.(text, type);
  }, [showToast]);
  const clearNotice = useCallback(() => { setValue(null); }, []);
  return {
    showNotice,
    clearNotice,
    notice: value && <AccountActionFeedback text={value.text} type={value.type} />,
  };
}

function AccountActionFeedback({ text, type }: { text: string; type: NoticeType }) {
  const error = type === 'error';
  return (
    <p role={error ? 'alert' : 'status'} className={`break-words text-[length:var(--type-body)] ${error ? 'text-[var(--brand-color-error-text)] dark:text-red-200' : uiSurfaces.textSecondary}`}>
      {text}
    </p>
  );
}

type Confirmation = Pick<ConfirmDialogProps, 'title' | 'description' | 'confirmLabel' | 'variant'> & {
  perform: (isCurrent: () => boolean) => void | Promise<void>;
  failureMessage?: string;
};

type ConfirmationState = {
  scope: string | null;
  generation: object;
  request: Confirmation | null;
  failure: string | null;
};

function newConfirmationState(scope: string | null): ConfirmationState {
  return { scope, generation: {}, request: null, failure: null };
}

/** Tie a destructive action to the viewer and the record version that requested it. */
export function useAccountConfirmation(scope: string | null) {
  const toast = useOptionalToast();
  const [state, setState] = useState(() => newConfirmationState(scope));
  if (state.scope !== scope) setState(newConfirmationState(scope));
  const view = state.scope === scope ? state : null;

  const generation = useRef<object | null>(null);
  const pending = useRef<Confirmation | null>(null);
  const busy = useRef(false);

  useLayoutEffect(() => {
    generation.current = view?.generation ?? null;
    pending.current = view?.request ?? null;
    return () => {
      generation.current = null;
      pending.current = null;
    };
  }, [view]);

  function requestConfirmation(request: Confirmation) {
    if (scope === null || !view || generation.current !== view.generation || pending.current || busy.current) return;
    const entry = { ...request };
    pending.current = entry;
    setState({ ...view, request: entry, failure: null });
  }

  function consume(request: Confirmation) {
    if (!view || generation.current !== view.generation || pending.current !== request) return false;
    pending.current = null;
    setState({ ...view, request: null });
    return true;
  }

  async function performConfirmed(request: Confirmation) {
    if (busy.current || !consume(request)) return;
    const expected = generation.current;
    const isCurrent = () => generation.current === expected;
    busy.current = true;
    try {
      await request.perform(isCurrent);
    } catch {
      if (isCurrent()) {
        const failure = request.failureMessage ?? '操作失败，请稍后重试。';
        setState(previous => ({ ...previous, failure }));
        toast?.show(failure, 'error');
      }
    } finally {
      busy.current = false;
    }
  }

  const request = view?.request;
  const confirmationProps: ConfirmDialogProps | null = request ? {
    open: true,
    title: request.title,
    description: request.description,
    variant: request.variant,
    confirmLabel: request.confirmLabel,
    onCancel: () => { consume(request); },
    onConfirm: () => { void performConfirmed(request); },
  } : null;

  return {
    requestConfirmation,
    confirmationProps,
    confirmation: (
      <>
        {request && (
          <ConfirmDialog
            open
            title={request.title}
            description={request.description}
            variant={request.variant}
            confirmLabel={request.confirmLabel}
            onCancel={() => { consume(request); }}
            onConfirm={() => { void performConfirmed(request); }}
          />
        )}
        {view?.failure && <AccountActionFeedback text={view.failure} type="error" />}
      </>
    ),
  };
}
