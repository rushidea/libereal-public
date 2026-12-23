import { describe, expect, it } from 'vitest';
import { buildTotpUri, generateTotpSecret, resolveTotpIssuer } from '@/lib/security/mfa-totp';

describe('resolveTotpIssuer', () => {
  it('returns LIBEREAL-Staging when LIBEREAL_RUNTIME_ENV is staging', () => {
    expect(resolveTotpIssuer({ LIBEREAL_RUNTIME_ENV: 'staging', AUTH_URL: 'https://libereal.cn' })).toBe('LIBEREAL-Staging');
  });

  it('returns LIBEREAL-Staging for staging hostnames', () => {
    expect(resolveTotpIssuer({ AUTH_URL: 'https://staging.libereal.cn' })).toBe('LIBEREAL-Staging');
    expect(resolveTotpIssuer({ NEXTAUTH_URL: 'https://staging.example.com' })).toBe('LIBEREAL-Staging');
  });

  it('returns LIBEREAL-Local for localhost URLs', () => {
    expect(resolveTotpIssuer({ AUTH_URL: 'http://localhost:3000' })).toBe('LIBEREAL-Local');
    expect(resolveTotpIssuer({ NEXT_PUBLIC_SITE_URL: 'http://127.0.0.1:3000' })).toBe('LIBEREAL-Local');
  });

  it('defaults to LIBEREAL-Prod for production or unset/malformed URLs', () => {
    expect(resolveTotpIssuer({ AUTH_URL: 'https://libereal.cn' })).toBe('LIBEREAL-Prod');
    expect(resolveTotpIssuer({})).toBe('LIBEREAL-Prod');
    expect(resolveTotpIssuer({ AUTH_URL: 'not-a-url' })).toBe('LIBEREAL-Prod');
  });

  it('embeds the resolved issuer in the otpauth URI', () => {
    const secret = generateTotpSecret();
    const uri = buildTotpUri(secret, 'admin@example.com', resolveTotpIssuer({ AUTH_URL: 'https://staging.libereal.cn' }));
    expect(uri).toContain('otpauth://totp/LIBEREAL-Staging%3Aadmin%40example.com?');
    expect(uri).toContain('issuer=LIBEREAL-Staging');
  });
});
