import { NextRequest, NextResponse } from 'next/server';
import { getSceneBySlug } from '@/data/scenes';
import { getSceneMerchandising, searchSceneSwapProducts } from '@/lib/scene-merchandising';

const PRIVATE_NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
} as const;

type RouteContext = {
  params: Promise<{ slug: string }>;
};

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const { slug } = await context.params;
    const normalizedSlug = slug?.trim() ?? '';
    if (!normalizedSlug || !getSceneBySlug(normalizedSlug)) {
      return NextResponse.json(
        { error: 'Scene not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }

    const searchParams = new URL(req.url).searchParams;
    const mode = searchParams.get('mode')?.trim();

    if (mode === 'swap') {
      const limitParam = searchParams.get('limit');
      const parsedLimit = limitParam ? Number(limitParam) : undefined;
      const products = await searchSceneSwapProducts({
        query: searchParams.get('q') ?? searchParams.get('search') ?? searchParams.get('keyword') ?? undefined,
        cat: searchParams.get('cat') ?? searchParams.get('category') ?? undefined,
        sub: searchParams.get('sub') ?? undefined,
        application: searchParams.get('application') ?? undefined,
        limit: parsedLimit !== undefined && Number.isFinite(parsedLimit) ? parsedLimit : undefined,
      });
      return NextResponse.json({ products }, { headers: PRIVATE_NO_STORE_HEADERS });
    }

    const rotateParam = searchParams.get('rotate');
    const parsedRotate = rotateParam ? Number(rotateParam) : undefined;
    const payload = await getSceneMerchandising(normalizedSlug, {
      rotationSeed:
        parsedRotate !== undefined && Number.isFinite(parsedRotate) ? parsedRotate : undefined,
    });
    return NextResponse.json(payload, { headers: PRIVATE_NO_STORE_HEADERS });
  } catch (error) {
    console.error('[scenes merchandising GET] error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
}
