import { Readable } from 'node:stream';
import type { SupplierRecord } from './supplier-stock';

export const maxUploadBytes = 5 * 1024 * 1024;

export async function parseSupplierFile(name: string, data: Buffer): Promise<SupplierRecord[]> {
  if (data.length > maxUploadBytes) throw new Error('INVALID_FILE_SIZE');
  if (/\.json$/i.test(name)) {
    const value = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
    return Array.isArray(value) ? value : value?.records;
  }
  if (!/\.(csv|xlsx)$/i.test(name)) throw new Error('INVALID_FILE_FORMAT');
  const ExcelJS = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  try {
    if (/\.csv$/i.test(name)) {
      await workbook.csv.read(Readable.from([data]), { map: (value: string) => value });
    } else {
      await workbook.xlsx.load(Uint8Array.from(data).buffer);
    }
  } catch {
    throw new Error('INVALID_FILE_FORMAT');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount > 10001 || sheet.columnCount > 64) throw new Error('INVALID_SYNC_RECORDS');
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => {
    const key = cell.text.trim();
    if (headers.has(key)) throw new Error('INVALID_FILE_HEADERS');
    headers.set(key, column);
  });
  const rows: SupplierRecord[] = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const read = (key: string) => headers.has(key) ? row.getCell(headers.get(key)!).text.trim() : '';
    const quantity = read('supplierQuantity');
    if (quantity && !/^\d+$/.test(quantity)) throw new Error('INVALID_INVENTORY_QUANTITY');
    rows.push({
      brand: read('brand'), catalogNumber: read('catalogNumber'), supplierStatus: read('supplierStatus'),
      ...(headers.has('supplierQuantity') ? { supplierQuantity: quantity ? Number(quantity) : null } : {}),
      ...(headers.has('supplierLeadTime') ? { supplierLeadTime: read('supplierLeadTime') || null } : {}),
    });
  });
  return rows;
}
