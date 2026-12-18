import { NextResponse } from 'next/server';
import { listSitemapIndexEntries } from '@/lib/seo/sitemap-entries';
import { renderSitemapIndex, SITEMAP_XML_HEADERS } from '@/lib/seo/sitemap-xml';

export const dynamic = 'force-dynamic';

export async function GET() {
  const entries = await listSitemapIndexEntries();
  return new NextResponse(renderSitemapIndex(entries), {
    headers: SITEMAP_XML_HEADERS,
  });
}
