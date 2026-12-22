import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CLOUD_MAIL_URL, getCloudMailUrl } from '@/lib/cloud-mail';

describe('getCloudMailUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns DEFAULT_CLOUD_MAIL_URL when env is unset or blank', () => {
    vi.stubEnv('NEXT_PUBLIC_CLOUD_MAIL_URL', '');
    expect(getCloudMailUrl()).toBe(DEFAULT_CLOUD_MAIL_URL);
    vi.stubEnv('NEXT_PUBLIC_CLOUD_MAIL_URL', '   ');
    expect(getCloudMailUrl()).toBe(DEFAULT_CLOUD_MAIL_URL);
  });

  it('returns normalized custom valid http(s) URL with trailing slash stripped', () => {
    vi.stubEnv('NEXT_PUBLIC_CLOUD_MAIL_URL', 'https://mail.example.com/');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://example.com');
    expect(getCloudMailUrl()).toBe('https://mail.example.com');
  });

  it('falls back to DEFAULT_CLOUD_MAIL_URL for storefront self-URLs', () => {
    for (const badUrl of [
      'https://libereal.cn',
      'https://libereal.cn/',
      'https://staging.libereal.cn',
      'https://www.libereal.cn/',
    ]) {
      vi.stubEnv('NEXT_PUBLIC_CLOUD_MAIL_URL', badUrl);
      expect(getCloudMailUrl()).toBe(DEFAULT_CLOUD_MAIL_URL);
    }

    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://custom-store.example.com');
    vi.stubEnv('NEXT_PUBLIC_CLOUD_MAIL_URL', 'https://custom-store.example.com/');
    expect(getCloudMailUrl()).toBe(DEFAULT_CLOUD_MAIL_URL);
  });

  it('falls back to DEFAULT_CLOUD_MAIL_URL for invalid or non-http(s) URLs', () => {
    for (const badUrl of ['not-a-url', 'javascript:alert(1)', 'mailto:info@libereal.cn']) {
      vi.stubEnv('NEXT_PUBLIC_CLOUD_MAIL_URL', badUrl);
      expect(getCloudMailUrl()).toBe(DEFAULT_CLOUD_MAIL_URL);
    }
  });
});
