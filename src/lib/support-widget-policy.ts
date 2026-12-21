const SUPPORT_WIDGET_SUPPRESSED_PATH_PREFIXES = ['/research/trends', '/admin'];

export function shouldShowSupportWidget(pathname: string | null): boolean {
  if (pathname === null) return true;
  return !SUPPORT_WIDGET_SUPPRESSED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function extractViewingProductSlug(pathname: string | null | undefined): string | null {
  const slug = pathname?.split(/[?#]/, 1)[0].match(/^\/products\/([^/]+)\/?$/)?.[1];
  if (!slug || slug === 'catalog' || slug === 'categories') return null;
  try {
    return decodeURIComponent(slug).slice(0, 200).toWellFormed();
  } catch {
    return null;
  }
}
