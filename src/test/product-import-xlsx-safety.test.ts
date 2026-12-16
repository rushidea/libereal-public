import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  assertProductImportWorksheetBounds,
  inspectProductImportXlsx,
  MAX_XLSX_COLUMNS,
  MAX_XLSX_COMPRESSED_BYTES,
  MAX_XLSX_COMPRESSION_RATIO,
  MAX_XLSX_ENTRIES,
  MAX_XLSX_EXPANDED_BYTES,
  MAX_XLSX_ROWS,
} from '@/components/admin/products/product-import-xlsx-safety';

type ZipPart = { name: string; data: Uint8Array; compression?: 0 | 8; expandedSize?: number };

function put32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value, true);
}

function put16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

function zip(parts: ZipPart[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const part of parts) {
    const name = new TextEncoder().encode(part.name);
    const compression = part.compression ?? 0;
    const expandedSize = part.expandedSize ?? part.data.length;
    const local = new Uint8Array(30 + name.length + part.data.length);
    const localView = new DataView(local.buffer);
    put32(localView, 0, 0x04034b50);
    put16(localView, 4, 20);
    put16(localView, 8, compression);
    put32(localView, 18, part.data.length);
    put32(localView, 22, expandedSize);
    put16(localView, 26, name.length);
    local.set(name, 30);
    local.set(part.data, 30 + name.length);
    locals.push(local);

    const directory = new Uint8Array(46 + name.length);
    const directoryView = new DataView(directory.buffer);
    put32(directoryView, 0, 0x02014b50);
    put16(directoryView, 4, 20);
    put16(directoryView, 6, 20);
    put16(directoryView, 10, compression);
    put32(directoryView, 20, part.data.length);
    put32(directoryView, 24, expandedSize);
    put16(directoryView, 28, name.length);
    put32(directoryView, 42, offset);
    directory.set(name, 46);
    central.push(directory);
    offset += local.length;
  }
  const centralOffset = offset;
  const centralSize = central.reduce((sum, item) => sum + item.length, 0);
  const output = new Uint8Array(centralOffset + centralSize + 22);
  offset = 0;
  for (const local of locals) { output.set(local, offset); offset += local.length; }
  for (const directory of central) { output.set(directory, offset); offset += directory.length; }
  const eocd = new DataView(output.buffer, centralOffset + centralSize, 22);
  put32(eocd, 0, 0x06054b50);
  put16(eocd, 8, parts.length);
  put16(eocd, 10, parts.length);
  put32(eocd, 12, centralSize);
  put32(eocd, 16, centralOffset);
  return output;
}

async function deflate(input: Uint8Array): Promise<Uint8Array> {
  const stream = new Response(new Uint8Array(input) as BodyInit).body!.pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('product import XLSX safety boundary', () => {
  it('accepts a normal ExcelJS workbook', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('商品建档');
    sheet.addRow(['商品货号', '商品名称', '品牌']);
    sheet.addRow(['SYN-1', '合成商品', '示例品牌']);
    await expect(inspectProductImportXlsx(await workbook.xlsx.writeBuffer())).resolves.toBeUndefined();
  });

  it('rejects excessive file size and ZIP entry count', async () => {
    await expect(inspectProductImportXlsx(new Uint8Array(MAX_XLSX_COMPRESSED_BYTES + 1))).rejects.toThrow('INVALID_FILE_SIZE');
    const parts = Array.from({ length: MAX_XLSX_ENTRIES }, (_, i) => ({ name: 'media/' + i, data: bytes('x') }));
    parts.push({ name: 'xl/worksheets/sheet1.xml', data: bytes('<worksheet/>') });
    await expect(inspectProductImportXlsx(zip(parts))).rejects.toThrow('INVALID_FILE_FORMAT');
  });

  it('limits cumulative expansion independently of the per-entry size and ratio checks', async () => {
    const expandedSize = Math.floor(MAX_XLSX_EXPANDED_BYTES / 4) + 1;
    const expanded = new Uint8Array(expandedSize);
    // Deterministic incompressible prefix keeps the ratio below the independent guard.
    let seed = 12345;
    for (let i = 0; i < 100_000; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      expanded[i] = seed >>> 24;
    }
    const data = await deflate(expanded);
    expect(expandedSize / data.length).toBeLessThan(MAX_XLSX_COMPRESSION_RATIO);
    const parts: ZipPart[] = [{ name: 'xl/worksheets/sheet1.xml', data: bytes('<worksheet/>') }];
    for (let i = 0; i < 4; i++) parts.push({ name: 'xl/media/' + i, data, compression: 8, expandedSize });
    await expect(inspectProductImportXlsx(zip(parts))).rejects.toThrow('INVALID_SYNC_RECORDS');
  });

  it('rejects an extreme ZIP compression ratio', async () => {
    const padded = new Uint8Array(1_000_000);
    const compressed = await deflate(padded);
    const workbook = zip([
      { name: 'xl/worksheets/sheet1.xml', data: bytes('<worksheet><dimension ref="A1"/></worksheet>') },
      { name: 'xl/sharedStrings.xml', data: compressed, compression: 8, expandedSize: padded.length },
    ]);
    await expect(inspectProductImportXlsx(workbook)).rejects.toThrow('INVALID_SYNC_RECORDS');
  });

  it.each([
    '<dimension ref="A1:A10002"/>',
    '<dimension ref="A1:BM1"/>',
    '<row r="10002"/>',
    '<row r="1"><c r="BM1"/></row>',
    '<mergeCell ref="A1:XFD1"/>',
    '<dataValidation sqref="A1:A1048576"/>',
  ])('rejects oversized worksheet references before ExcelJS load (%s)', async tag => {
    const workbook = zip([{ name: 'xl/worksheets/sheet1.xml', data: bytes(`<worksheet>${tag}</worksheet>`) }]);
    await expect(inspectProductImportXlsx(workbook)).rejects.toThrow('INVALID_SYNC_RECORDS');
  });

  it('accepts the last allowed sparse cell and rechecks loaded worksheet bounds', async () => {
    const lastColumn = 'BL';
    const sparseCell = zip([{
      name: 'xl/worksheets/sheet1.xml',
      data: bytes(`<worksheet><sheetData><row r="${MAX_XLSX_ROWS}"><c r="${lastColumn}${MAX_XLSX_ROWS}"/></row></sheetData></worksheet>`),
    }]);
    await expect(inspectProductImportXlsx(sparseCell)).resolves.toBeUndefined();
    expect(() => assertProductImportWorksheetBounds({ rowCount: MAX_XLSX_ROWS + 1, columnCount: 1 })).toThrow('INVALID_SYNC_RECORDS');
    expect(() => assertProductImportWorksheetBounds({ rowCount: 1, columnCount: MAX_XLSX_COLUMNS + 1 })).toThrow('INVALID_SYNC_RECORDS');
  });
});
