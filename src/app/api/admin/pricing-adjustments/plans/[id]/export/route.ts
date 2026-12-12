import { pricingRoute } from '@/lib/pricing-adjustment-http';
import { readPlan } from '@/lib/pricing-adjustment-plans';
import { FILE_PRICE_FIELDS } from '@/lib/pricing-adjustment-rules';

function csvRow(values: unknown[]) {
  return values.map(value => {
    const raw = String(value ?? '');
    const safe = /^\s*[=+@-]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(',') + '\r\n';
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return pricingRoute(async actor => {
    const { id } = await context.params;
    const filter = new URL(request.url).searchParams.get('filter') ?? 'all';
    const fields = FILE_PRICE_FIELDS.filter(field => actor.canReadCostPrice || field !== 'costPrice');
    const columns = ['品牌', '商品名', '货号', '主规格', ...fields];
    if (filter !== 'unmatched') columns.push('status', 'warnings', ...fields.map(field => 'before_' + field));
    const load = (page: number) => readPlan(actor, id, { page, pageSize: 400, filter });
    let current = await load(1);
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('\uFEFF' + csvRow(columns)));
      },
      async pull(controller) {
        const rows = current.items.map(item => {
          const cells = [item.brand, item.importedName ?? item.productName, item.catalogNumber, item.spec,
            ...fields.map(field => (item.afterPrices ?? item.fields)?.[field])];
          if (filter !== 'unmatched') cells.push(item.status, item.warnings?.join('|'), ...fields.map(field => item.beforePrices?.[field]));
          return csvRow(cells);
        });
        controller.enqueue(encoder.encode(rows.join('')));
        if (current.page * current.pageSize >= current.total) controller.close();
        else current = await load(current.page + 1);
      },
    });
    return new Response(stream, { headers: {
      'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store',
      'Content-Disposition': 'attachment; filename="pricing-' + filter + '.csv"',
      'X-Content-Type-Options': 'nosniff',
    } });
  });
}
