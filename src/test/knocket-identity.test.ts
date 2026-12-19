import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import KnocketWidget from '@/components/KnocketWidget';
import { buildKnocketIdentifyPayload, extractViewingProductSlug } from '@/lib/knocket-identity';

const { useSession, usePathname } = vi.hoisted(() => ({ useSession: vi.fn(), usePathname: vi.fn() }));
vi.mock('next-auth/react', () => ({ useSession }));
vi.mock('next/navigation', () => ({ usePathname }));
vi.mock('next/script', () => ({
  default: ({ id, src, strategy }: { id: string; src: string; strategy: string }) => (
    createElement('script', { id, src, 'data-strategy': strategy })
  ),
}));

const user = {
  id: 'synthetic-user-1', name: 'Sample User', email: 'sample@example.invalid', role: 'admin',
  sessionId: 'synthetic-session', authLevel: 'synthetic-level', mfaMethod: 'synthetic-mfa',
  mfaVerifiedAt: '2030-01-01', password: 'synthetic-password', token: 'synthetic-token',
};

describe('Knocket identify payload', () => {
  it('has only the public widget identity fields and the current product', () => {
    expect(buildKnocketIdentifyPayload(user, '/products/SAMPLE%20SKU')).toEqual({
      userId: user.id, name: user.name, email: user.email,
      variables: { sitePath: '/products/SAMPLE%20SKU', accountType: 'staff', viewingProduct: 'SAMPLE SKU' },
    });
    expect(buildKnocketIdentifyPayload({ id: user.id, role: 'user' }, '/help?token=synthetic#faq')).toEqual({
      userId: user.id, variables: { sitePath: '/help', accountType: 'customer' },
    });
  });

  it('requires an authenticated ID and bounds all text fields', () => {
    expect(buildKnocketIdentifyPayload(undefined, '/')).toBeNull();
    expect(buildKnocketIdentifyPayload(null, null)).toBeNull();
    expect(buildKnocketIdentifyPayload({ ...user, id: '  ' }, '/')).toBeNull();
    const long = 'x'.repeat(400);
    const bounded = buildKnocketIdentifyPayload({ id: long, name: long, email: long }, '/products/' + long);
    expect(bounded?.userId).toHaveLength(128);
    expect(bounded?.name).toHaveLength(256);
    expect(bounded?.email).toHaveLength(320);
    expect(bounded?.variables.sitePath).toHaveLength(200);
    expect(bounded?.variables.viewingProduct).toHaveLength(200);
  });

  it.each(['orders', 'inquiries', 'addresses'])('omits the record ID from account %s paths', resource => {
    const accountPath = '/account/' + resource;
    expect(buildKnocketIdentifyPayload(user, accountPath + '/synthetic-private-id')?.variables.sitePath).toBe(accountPath);
  });

  it('recognizes product detail paths and excludes listings or malformed escapes', () => {
    expect(extractViewingProductSlug('/products/DEMO-1/')).toBe('DEMO-1');
    expect(extractViewingProductSlug('/products/DEMO%2F1')).toBe('DEMO/1');
    for (const path of [null, '/products', '/products/catalog', '/products/categories',
      '/products/sample/extra', '/products/%zz', '/help']) {
      expect(extractViewingProductSlug(path)).toBeNull();
    }
  });
});

describe('KnocketWidget', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_KNOCKET_IDENTIFIER', 'synthetic widget id');
    vi.stubEnv('NEXT_PUBLIC_NATIVE_SUPPORT_WIDGET_ENABLED', 'false');
    useSession.mockReturnValue({ status: 'unauthenticated', data: null });
    usePathname.mockReturnValue('/help');
  });

  afterEach(() => {
    cleanup();
    delete window.contactWidget;
    delete window.ContactWidgetOnReady;
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  const widget = () => createElement(KnocketWidget);
  const login = () => useSession.mockReturnValue({ status: 'authenticated', data: { user } });
  const logout = () => useSession.mockReturnValue({ status: 'unauthenticated', data: null });

  it('clears on guest mount, updates the signed-in product, and clears once on logout', () => {
    const identify = vi.fn();
    window.contactWidget = { identify };
    const view = render(widget());
    expect(identify).toHaveBeenCalledExactlyOnceWith({ userId: null });
    const script = view.container.querySelector('script#knocket');
    expect(script?.getAttribute('src')).toContain('identifier=synthetic%20widget%20id');
    expect(script?.getAttribute('data-strategy')).toBe('lazyOnload');

    login();
    view.rerender(widget());
    expect(identify).toHaveBeenLastCalledWith(buildKnocketIdentifyPayload(user, '/help'));

    usePathname.mockReturnValue('/products/DEMO-1');
    view.rerender(widget());
    expect(identify).toHaveBeenLastCalledWith(buildKnocketIdentifyPayload(user, '/products/DEMO-1'));

    logout();
    view.rerender(widget());
    usePathname.mockReturnValue('/about');
    view.rerender(widget());
    expect(identify).toHaveBeenLastCalledWith({ userId: null });
    expect(identify).toHaveBeenCalledTimes(4);
  });

  it('preserves existing ready-queue listeners and removes a stale pre-logout identity', () => {
    const prior = vi.fn();
    const queued = [prior];
    window.ContactWidgetOnReady = queued;
    login();
    const view = render(widget());
    expect(window.ContactWidgetOnReady).toBe(queued);
    expect(queued).toHaveLength(2);
    const stale = queued[1];
    logout();
    view.rerender(widget());
    expect(queued).toEqual([prior, expect.any(Function)]);
    expect(queued[1]).not.toBe(stale);
    window.contactWidget = { identify: vi.fn() };
    stale();
    queued.forEach(listener => listener());
    expect(prior).toHaveBeenCalledOnce();
    expect(window.contactWidget.identify).toHaveBeenCalledExactlyOnceWith({ userId: null });
  });

  it('waits for a definite guest session and retries the clear when the SDK is ready', () => {
    useSession.mockReturnValue({ status: 'loading', data: null });
    const identify = vi.fn().mockImplementationOnce(() => { throw new Error('SDK initializing'); });
    window.contactWidget = { identify };
    const view = render(widget());
    expect(identify).not.toHaveBeenCalled();

    logout();
    view.rerender(widget());
    const readiness = window.ContactWidgetOnReady as () => void;
    readiness();
    readiness();
    expect(identify.mock.calls).toEqual([[{ userId: null }], [{ userId: null }]]);
  });

  it('chains a ready callback and sends the current identity once the SDK becomes available', () => {
    const prior = vi.fn();
    window.ContactWidgetOnReady = prior;
    login();
    const view = render(widget());
    const identify = vi.fn();
    window.contactWidget = { identify };
    const readiness = window.ContactWidgetOnReady as (widgetState: string) => void;
    readiness('ready');
    readiness('ready again');
    expect(prior).toHaveBeenCalledTimes(2);
    expect(prior).toHaveBeenLastCalledWith('ready again');
    expect(identify).toHaveBeenCalledExactlyOnceWith(buildKnocketIdentifyPayload(user, '/help'));
    view.unmount();
    expect(window.ContactWidgetOnReady).toBe(prior);
  });

  it('keeps the script and identification disabled on suppressed routes or without an identifier', () => {
    login();
    const identify = vi.fn();
    window.contactWidget = { identify };
    usePathname.mockReturnValue('/research/trends/topic');
    const view = render(widget());
    expect(view.container.querySelector('script')).toBeNull();
    usePathname.mockReturnValue('/help');
    vi.stubEnv('NEXT_PUBLIC_KNOCKET_IDENTIFIER', '');
    view.rerender(widget());
    expect(view.container.querySelector('script')).toBeNull();
    expect(identify).not.toHaveBeenCalled();
  });
});
