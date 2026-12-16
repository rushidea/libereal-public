import { AdjustmentError, integer, type Input } from './pricing-adjustment-contract';
import { boundedBody, jsonBody, pricingRoute } from './pricing-adjustment-http';
import { parsePricingAdjustmentFile } from './pricing-adjustment-upload';
import { DEFAULT_FILE_ADJUSTMENT_REASON, toCatalogPriceItem } from './pricing-adjustment-import';
import { parsePriceAdjustmentRequest } from './pricing-adjustment-rules';
import { checkCostAccess, previewPriceAdjustment } from './pricing-adjustment-service';
import { ingestPreviewChunk } from './pricing-adjustment-preview-batch';
import { readPlan } from './pricing-adjustment-plans';
import { applySheetMatchDecisions } from './pricing-adjustment-sheet-matches';

async function spreadsheet(request: Request) {
  const bytes = await boundedBody(request, 6 * 1024 * 1024 + 64 * 1024);
  const replay = new Request(request.url, { method: 'POST', headers: request.headers, body: bytes });
  const form = await replay.formData().catch(() => null);
  const file = form?.get('file');
  if (!form || !file || typeof file === 'string' || form.getAll('file').length !== 1) throw new AdjustmentError('请上传一份 Excel 或 CSV 文件');
  if (file.size > 5 * 1024 * 1024) throw new AdjustmentError('文件不能超过 5 MiB', 413);
  if (form.getAll('manuallyResolved').length > 1) throw new AdjustmentError('请提交一份人工匹配结果');
  const body: Input = Object.fromEntries(form);
  const parsed = await parsePricingAdjustmentFile(file.name, Buffer.from(await file.arrayBuffer()), {
    sheetName: typeof body.sheetName === 'string' ? body.sheetName : undefined,
    sheetIndex: body.sheetIndex == null ? undefined : integer(body.sheetIndex, 0, 0, 15),
    selectedBrand: typeof body.brand === 'string' ? body.brand : undefined,
  });
  if (!parsed.ok) throw new AdjustmentError(parsed.error, 400, parsed.code, { rowErrors: parsed.rowErrors, ...parsed.metadata });
  const invalid = parsed.rows.filter(row => row.status === 'invalid');
  if (invalid.length) throw new AdjustmentError('表格包含无效行', 400, 'INVALID_ROWS', {
    rowErrors: invalid.map(row => ({ row: row.rowNumber, column: 'spec', code: 'INVALID_SPEC', message: row.note })),
    ...parsed.metadata, wide: parsed.wide,
  });
  const catalogItems = applySheetMatchDecisions(parsed.rows.map(toCatalogPriceItem), form.get('manuallyResolved'));
  return {
    input: { ...body, mode: 'file', scope: 'catalog', reason: body.reason || DEFAULT_FILE_ADJUSTMENT_REASON,
      catalogItems } as Input,
    metadata: { ...parsed.metadata, wide: parsed.wide, rowErrors: [] },
  };
}

export function previewRoute(request: Request, chunk = false) {
  return pricingRoute(async actor => {
    const multipart = request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data');
    const { input, metadata } = multipart && !chunk
      ? await spreadsheet(request)
      : { input: request.method === 'GET' ? Object.fromEntries(new URL(request.url).searchParams)
        : await jsonBody(request, chunk ? 512 * 1024 : 5 * 1024 * 1024), metadata: {} };
    if ('planId' in input || request.method === 'GET') {
      const keys = ['planId', 'page', 'pageSize', 'chunkIndex', 'chunkSize', 'filter'];
      if (typeof input.planId !== 'string' || Object.keys(input).some(key => !keys.includes(key))) throw new AdjustmentError('请重新生成预览');
      return { preview: await readPlan(actor, input.planId, input) };
    }
    const parsed = parsePriceAdjustmentRequest(input);
    if (!parsed.ok) throw new AdjustmentError(parsed.error, 400, 'INVALID_ADJUSTMENT',
      'rowErrors' in parsed ? { rowErrors: parsed.rowErrors } : undefined);
    if ('target' in parsed.value) throw new AdjustmentError('请使用品牌默认折扣接口');
    try {
      checkCostAccess(actor, parsed.value);
      if (chunk) return ingestPreviewChunk(actor, input, parsed.value);
      return { preview: await previewPriceAdjustment(actor, parsed.value, metadata, input) };
    } catch (error) {
      // A valid workbook can still have a sheet that cannot be priced.
      // Keep the worksheet selector available for the operator in that case.
      if (multipart && error instanceof AdjustmentError) {
        throw new AdjustmentError(error.message, error.status, error.code, { ...metadata, ...error.details });
      }
      throw error;
    }
  });
}
