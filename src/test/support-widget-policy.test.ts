import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SupportWidget from '@/components/SupportWidget';
import { extractViewingProductSlug, shouldShowSupportWidget } from '@/lib/support-widget-policy';

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname }));

describe('Support widget route policy', () => {
  it('suppresses the support widget on admin and knowledge routes', () => {
    expect(shouldShowSupportWidget('/research/trends')).toBe(false);
    expect(shouldShowSupportWidget('/research/trends/trac-engineering-components')).toBe(false);
    expect(shouldShowSupportWidget('/admin')).toBe(false);
    expect(shouldShowSupportWidget('/admin/orders')).toBe(false);
    expect(shouldShowSupportWidget('/admin/users/1')).toBe(false);
  });

  it('allows the support widget on storefront routes and non-matching prefixes', () => {
    expect(shouldShowSupportWidget('/')).toBe(true);
    expect(shouldShowSupportWidget('/products/CAS9PL-50UG')).toBe(true);
    expect(shouldShowSupportWidget('/research/trends-other')).toBe(true);
    expect(shouldShowSupportWidget('/administrator')).toBe(true);
    expect(shouldShowSupportWidget(null)).toBe(true);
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

describe('SupportWidget', () => {
  beforeEach(() => {
    usePathname.mockReturnValue('/help');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        ok: true,
        enabled: true,
        aiOnline: true,
        humanVerificationRequired: false,
        conversation: null,
        messages: [],
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('renders native support widget without any script tags when enabled on storefront', () => {
    vi.stubEnv('NEXT_PUBLIC_NATIVE_SUPPORT_WIDGET_ENABLED', 'true');
    const { container } = render(createElement(SupportWidget));
    expect(container.querySelector('[data-native-support-widget="true"]')).not.toBeNull();
    expect(container.querySelector('[data-support-launcher="true"]')).not.toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });

  it.each(['/admin', '/admin/orders', '/research/trends'])(
    'renders nothing and zero scripts on suppressed route %s',
    (pathname) => {
      vi.stubEnv('NEXT_PUBLIC_NATIVE_SUPPORT_WIDGET_ENABLED', 'true');
      usePathname.mockReturnValue(pathname);
      const { container } = render(createElement(SupportWidget));
      expect(container.innerHTML).toBe('');
      expect(container.querySelector('script')).toBeNull();
    },
  );

  it('renders nothing and never falls back to a third-party script when disabled', () => {
    vi.stubEnv('NEXT_PUBLIC_NATIVE_SUPPORT_WIDGET_ENABLED', 'false');
    vi.stubEnv('NEXT_PUBLIC_KNOCKET_IDENTIFIER', 'legacy-unused-id');
    const { container } = render(createElement(SupportWidget));
    expect(container.innerHTML).toBe('');
    expect(container.querySelector('script')).toBeNull();
  });
});
