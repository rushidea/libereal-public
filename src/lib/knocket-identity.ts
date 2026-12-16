export type KnocketIdentifyPayload = {
  userId: string;
  name?: string;
  email?: string;
  variables: {
    sitePath: string;
    accountType: 'staff' | 'customer';
    viewingProduct?: string;
  };
};

type KnocketUser = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  role?: string | null;
};

export function extractViewingProductSlug(pathname: string | null | undefined): string | null {
  const slug = pathname?.split(/[?#]/, 1)[0].match(/^\/products\/([^/]+)\/?$/)?.[1];
  if (!slug || slug === 'catalog' || slug === 'categories') return null;
  try {
    return decodeURIComponent(slug).slice(0, 200).toWellFormed();
  } catch {
    return null;
  }
}

export function buildKnocketIdentifyPayload(
  user: KnocketUser | null | undefined, pathname: string | null,
): KnocketIdentifyPayload | null {
  const userId = user?.id?.trim().slice(0, 128).toWellFormed();
  if (!userId) return null;
  const name = user?.name?.trim().slice(0, 256).toWellFormed();
  const email = user?.email?.trim().slice(0, 320).toWellFormed();
  const sitePath = (pathname?.split(/[?#]/, 1)[0] ?? '')
    .replace(/^(\/account\/(?:orders|inquiries|addresses))\/[^/].*$/, '$1')
    .slice(0, 200).toWellFormed();
  const viewingProduct = extractViewingProductSlug(pathname);
  return {
    userId,
    ...(name ? { name } : {}),
    ...(email ? { email } : {}),
    variables: {
      sitePath,
      accountType: user?.role === 'admin' ? 'staff' : 'customer',
      ...(viewingProduct ? { viewingProduct } : {}),
    },
  };
}
