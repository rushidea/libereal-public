import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';

type EmptyStateAction = { label: string } & (
  | { href: string; onClick?: never }
  | { href?: never; onClick: () => void }
);

export type EmptyStateProps = {
  title: string;
  body?: ReactNode;
  icon?: ReactNode;
  primaryAction?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  className?: string;
};

function Action({ action, primary }: { action: EmptyStateAction; primary?: boolean }) {
  const className = `${primary ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-4 text-[length:var(--type-card-button)]!`;
  return action.href !== undefined
    ? <a href={action.href} className={className}>{action.label}</a>
    : <button type="button" onClick={action.onClick} className={className}>{action.label}</button>;
}

export function EmptyState({ title, body, icon, primaryAction, secondaryAction, className = '' }: EmptyStateProps) {
  return (
    <div className={`flex min-w-0 flex-col items-center gap-3 py-8 text-center ${className}`}>
      {icon && <span className={uiSurfaces.iconTile} aria-hidden="true">{icon}</span>}
      <h2 className={`${uiSurfaces.titleText} ${uiSurfaces.headingBalance} break-words text-[length:var(--type-card-title)] font-medium`}>{title}</h2>
      {body && <div className={`${uiSurfaces.textSecondary} break-words text-[length:var(--type-card-body)]`}>{body}</div>}
      {(primaryAction || secondaryAction) && (
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          {primaryAction && <Action action={primaryAction} primary />}
          {secondaryAction && <Action action={secondaryAction} />}
        </div>
      )}
    </div>
  );
}
