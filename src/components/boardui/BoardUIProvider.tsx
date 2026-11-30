'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { UNSAFE_PortalProvider } from 'react-aria/PortalProvider';
import { DirectionProvider } from './foundations/direction/direction';
import './styles/scoped.generated.css';

/** Tokens, controls and every floating overlay share one isolated theme root.
 * The plain portal div must stay outside any data-overlay-container. */
export function BoardUIProvider({ children }: { children: ReactNode }) {
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const getContainer = useCallback(() => portal, [portal]);
  return <div className="boardui-scope" dir="ltr">
    <DirectionProvider locale="zh-CN">
      <UNSAFE_PortalProvider getContainer={getContainer}>
        {children}
        <div ref={setPortal} data-boardui-portals="" />
      </UNSAFE_PortalProvider>
    </DirectionProvider>
  </div>;
}
