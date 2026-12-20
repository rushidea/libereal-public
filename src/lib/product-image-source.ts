const PRODUCT_IMAGE_ORIGIN = 'https://example.invalid';

/** Match the site's existing image policy before an image request reaches the browser. */
export function isSecureProductImageSource(value?: string | null): boolean {
  // Check the raw input before trim() or URL parsing can remove control characters.
  if (!value || /[\u0000-\u001F\u007F\\]/.test(value)) return false;
  const source = value.trim();
  if (!source) return false;
  try {
    if (source.startsWith('/')) {
      return !source.startsWith('//') && new URL(source, PRODUCT_IMAGE_ORIGIN).origin === PRODUCT_IMAGE_ORIGIN;
    }
    const url = new URL(source);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}
