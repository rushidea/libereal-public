/** Match the site's existing image policy before an image request reaches the browser. */
export function isSecureProductImageSource(value?: string | null): boolean {
  const source = value?.trim();
  if (!source || source.includes('\\')) return false;
  if (source.startsWith('/')) return !source.startsWith('//');
  try {
    const url = new URL(source);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}
