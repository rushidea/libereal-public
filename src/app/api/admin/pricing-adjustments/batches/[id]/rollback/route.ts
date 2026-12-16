import { mutationRoute } from '@/lib/pricing-adjustment-http';
import { rollbackBatch } from '@/lib/pricing-adjustment-batches';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return mutationRoute(request, ['onDrift'], async (actor, body) => rollbackBatch(actor, (await context.params).id, body));
}
