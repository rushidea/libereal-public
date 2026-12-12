import { previewRoute } from '@/lib/pricing-adjustment-preview-handler';

export const maxDuration = 300;

export async function POST(request: Request) {
  return previewRoute(request, false);
}

export const GET = POST;
