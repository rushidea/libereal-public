'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useRef } from 'react';
import StorefrontSupportWidget from '@/components/StorefrontSupportWidget';
import {
  buildKnocketIdentifyPayload,
  extractViewingProductSlug,
  type KnocketIdentifyPayload,
} from '@/lib/knocket-identity';
import { shouldLoadKnocket } from '@/lib/knocket-policy';

const KNOCKET_SDK_VERSION = '1792006311077';

type ReadyListener = (this: unknown, ...args: unknown[]) => void;

declare global {
  interface Window {
    contactWidget?: {
      identify?: (payload: KnocketIdentifyPayload | { userId: null }) => void;
      hideFloat?: () => void;
      openFloat?: () => void;
      open?: () => void;
      close?: () => void;
      show?: () => void;
      hide?: () => void;
    };
    ContactWidgetOnReady?: ReadyListener | ReadyListener[];
  }
}

function subscribeToWidgetReady(listener: ReadyListener) {
  const previous = window.ContactWidgetOnReady;
  if (Array.isArray(previous)) {
    previous.push(listener);
    return () => {
      const index = previous.indexOf(listener);
      if (index !== -1) previous.splice(index, 1);
    };
  }

  const callback: ReadyListener = function (...args) {
    try {
      previous?.apply(this, args);
    } finally {
      listener();
    }
  };
  window.ContactWidgetOnReady = callback;
  return () => {
    if (window.ContactWidgetOnReady === callback) window.ContactWidgetOnReady = previous;
  };
}

export default function KnocketWidget() {
  const pathname = usePathname();
  const identifier = process.env.NEXT_PUBLIC_KNOCKET_IDENTIFIER?.trim();
  const { data: session, status } = useSession();
  const { id, name, email, role } = session?.user ?? {};
  const wasIdentifiedRef = useRef(false);
  const clearedGuestRef = useRef(false);
  const applyIdentityRef = useRef<ReadyListener | null>(null);
  const enabled = Boolean(identifier && shouldLoadKnocket(pathname));
  const storefrontAiEnabled =
    process.env.NEXT_PUBLIC_STOREFRONT_AI_SUPPORT_ENABLED === 'true'
    && shouldLoadKnocket(pathname)
    && !pathname?.startsWith('/admin');

  const hideKnocketFloatIfNeeded = useCallback(() => {
    if (!storefrontAiEnabled) return;
    try {
      window.contactWidget?.hideFloat?.();
    } catch {
      // Ignore SDK timing failures before the widget finishes booting.
    }
  }, [storefrontAiEnabled]);

  const openHumanChat = useCallback(() => {
    const widget = window.contactWidget;
    if (!widget) return false;
    try {
      widget.openFloat?.();
      if (typeof widget.open === 'function') {
        widget.open();
        return true;
      }
      if (typeof widget.show === 'function') {
        widget.show();
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!enabled || !storefrontAiEnabled) return;
    hideKnocketFloatIfNeeded();
    return subscribeToWidgetReady(hideKnocketFloatIfNeeded);
  }, [enabled, storefrontAiEnabled, hideKnocketFloatIfNeeded]);

  useEffect(() => {
    if (status === 'authenticated') clearedGuestRef.current = false;
    if (!enabled) return;
    const shouldClearGuest = status === 'unauthenticated' && (wasIdentifiedRef.current || !clearedGuestRef.current);
    const payload = status === 'authenticated' ? buildKnocketIdentifyPayload({ id, name, email, role }, pathname)
      : shouldClearGuest ? { userId: null } : null;
    if (!payload) return;

    let applied = false;
    const apply = () => {
      hideKnocketFloatIfNeeded();
      const widget = window.contactWidget;
      if (applyIdentityRef.current !== apply || applied || !widget?.identify) return;
      try {
        widget.identify(payload);
        wasIdentifiedRef.current = payload.userId !== null;
        clearedGuestRef.current = payload.userId === null;
        applied = true;
      } catch {
        // The SDK may still be initializing. Its ready callback can retry.
      }
    };
    applyIdentityRef.current = apply;
    apply();
    const unsubscribe = applied ? undefined : subscribeToWidgetReady(apply);
    return () => {
      applyIdentityRef.current = null;
      unsubscribe?.();
    };
  }, [enabled, identifier, status, id, name, email, role, pathname, hideKnocketFloatIfNeeded]);

  if (!enabled && !storefrontAiEnabled) return null;

  return (
    <>
      {enabled && identifier && (
        <Script
          id="knocket"
          src={`https://trtc.io/knocket-sdk/sdk.js?identifier=${encodeURIComponent(identifier)}&v=${KNOCKET_SDK_VERSION}`}
          strategy="lazyOnload"
          onReady={() => {
            hideKnocketFloatIfNeeded();
            applyIdentityRef.current?.();
          }}
        />
      )}
      {storefrontAiEnabled && (
        <StorefrontSupportWidget
          viewingProduct={extractViewingProductSlug(pathname)}
          knocketAvailable={Boolean(identifier)}
          onOpenHumanChat={openHumanChat}
        />
      )}
    </>
  );
}
