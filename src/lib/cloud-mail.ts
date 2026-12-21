/** Cloud Mail Webmail (maillab/cloud-mail on Cloudflare Workers). */
export const DEFAULT_CLOUD_MAIL_URL = 'https://mail.libereal.cn';

const STOREFRONT_HOSTS = new Set(['libereal.cn', 'www.libereal.cn', 'staging.libereal.cn']);

export function getCloudMailUrl(): string {
  const raw = process.env.NEXT_PUBLIC_CLOUD_MAIL_URL?.trim();
  if (!raw) return DEFAULT_CLOUD_MAIL_URL;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_CLOUD_MAIL_URL;
    }
    const normalized = raw.replace(/\/$/, '');
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, '');
    if (siteUrl && normalized === siteUrl) {
      return DEFAULT_CLOUD_MAIL_URL;
    }
    if (STOREFRONT_HOSTS.has(parsed.hostname.toLowerCase())) {
      return DEFAULT_CLOUD_MAIL_URL;
    }
    return normalized;
  } catch {
    return DEFAULT_CLOUD_MAIL_URL;
  }
}
