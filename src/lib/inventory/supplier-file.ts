import { Readable } from 'node:stream';
import { inflateRawSync } from 'node:zlib';
import type { SupplierRecord } from './supplier-stock';

export const maxUploadBytes = 5 * 1024 * 1024;
export const maxInflatedXlsxBytes = 25 * 1024 * 1024;
export const maxXlsxSheets = 16;
export const maxXlsxRows = 10001;
const maxXlsxEntries = 512;
const maxWorkbookCells = 64 * maxXlsxRows;
const maxDataValidationRanges = 1024;
const maxDataValidationRows = maxXlsxRows;
const maxZipEntryBytes = 8 * 1024 * 1024;

export type SupplierFileRowError = {
  row: number;
  column?: string;
  code: string;
};

export class SupplierFileError extends Error {
  readonly rowErrors?: SupplierFileRowError[];

  constructor(readonly code: string, rowErrors?: SupplierFileRowError[]) {
    const first = rowErrors?.[0];
    super(first?.code === 'NUMERIC_CATALOG_NUMBER'
      ? `第 ${first.row} 行 ${first.column} 货号不能为数字，请将货号按文本格式保存后重新导入`
      : code);
    this.name = 'SupplierFileError';
    this.rowErrors = rowErrors;
  }
}

type ZipEntry = {
  name: string;
  compression: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
};

function invalidFile(): never {
  throw new Error('INVALID_FILE_FORMAT');
}

function cellReference(value: string) {
  const match = /^\$?([A-Z]+)\$?(\d+)$/i.exec(value.trim());
  if (!match) throw new Error('INVALID_SYNC_RECORDS');
  let column = 0;
  for (const character of match[1].toUpperCase()) column = column * 26 + character.charCodeAt(0) - 64;
  const row = Number(match[2]);
  if (!Number.isSafeInteger(row) || row < 1 || row > maxXlsxRows || column < 1 || column > 64) {
    throw new Error('INVALID_SYNC_RECORDS');
  }
  return { row, column };
}

// Count fields before ExcelJS materializes rows. Quoted commas and newlines
// are data, and an escaped quote does not terminate a quoted field.
function validateCsv(data: Buffer) {
  let rows = 1;
  let columns = 1;
  let quoted = false;
  for (let i = 0; i < data.length; i++) {
    if (data[i] === 34) {
      if (quoted && data[i + 1] === 34) i++;
      else quoted = !quoted;
    } else if (!quoted && data[i] === 44) {
      if (++columns > 64) throw new Error('INVALID_SYNC_RECORDS');
    } else if (!quoted && (data[i] === 10 || data[i] === 13)) {
      if (data[i] === 13 && data[i + 1] === 10) i++;
      if (i + 1 < data.length && ++rows > maxXlsxRows) throw new Error('INVALID_SYNC_RECORDS');
      columns = 1;
    }
  }
  if (quoted) invalidFile();
}

function validateWorksheetXml(xml: Buffer, budget: {
  cells: number; merges: number; dataValidationRanges: number; dataValidationRows: number;
}) {
  const text = xml.toString('utf8');
  let rows = 0;
  for (const [tag, kind] of text.matchAll(/<(row|c|mergeCell|dimension|dataValidation)\b[^<>]*>/gi)) {
    const type = kind.toLowerCase();
    if (type === 'row' || type === 'c') {
      if (type === 'row' && ++rows > maxXlsxRows) throw new Error('INVALID_SYNC_RECORDS');
      if (type === 'c' && ++budget.cells > maxWorkbookCells) throw new Error('INVALID_SYNC_RECORDS');
      const ref = /\sr\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
      if (ref) cellReference(type === 'row' ? 'A' + ref : ref);
      continue;
    }
    if (type === 'datavalidation') {
      const sqref = /\ssqref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.trim();
      if (!sqref) throw new Error('INVALID_SYNC_RECORDS');
      for (const reference of sqref.split(/\s+/)) {
        const range = reference.split(':');
        if (range.length > 2 || !range[0]) throw new Error('INVALID_SYNC_RECORDS');
        const [first, last = first] = range.map(cellReference);
        if (last.row < first.row || last.column < first.column) throw new Error('INVALID_SYNC_RECORDS');
        const height = last.row - first.row + 1;
        const width = last.column - first.column + 1;
        if (++budget.dataValidationRanges > maxDataValidationRanges ||
            (budget.dataValidationRows += height) > maxDataValidationRows ||
            (budget.cells += height * width) > maxWorkbookCells) {
          throw new Error('INVALID_SYNC_RECORDS');
        }
      }
      continue;
    }
    const range = /\sref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.split(':');
    if (!range || range.length > 2) throw new Error('INVALID_SYNC_RECORDS');
    const [first, last = first] = range.map(cellReference);
    if (type === 'mergecell') {
      // ExcelJS expands every merge and compares it with earlier merges.
      budget.cells += (Math.abs(last.row - first.row) + 1) * (Math.abs(last.column - first.column) + 1);
      if (++budget.merges > 1024 || budget.cells > maxWorkbookCells) throw new Error('INVALID_SYNC_RECORDS');
    }
  }
}

function inspectXlsxZip(data: Buffer) {
  // Locate the EOCD from the end so a ZIP comment cannot make us trust a
  // caller-provided central-directory offset without checking its bounds.
  const start = Math.max(0, data.length - 0xffff - 22);
  let eocd = -1;
  for (let offset = data.length - 22; offset >= start; offset--) {
    if (offset >= 0 && data.readUInt32LE(offset) === 0x06054b50 && offset + 22 <= data.length &&
        offset + 22 + data.readUInt16LE(offset + 20) === data.length) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0 || eocd + 22 > data.length) return invalidFile();
  const disk = data.readUInt16LE(eocd + 4);
  const centralDisk = data.readUInt16LE(eocd + 6);
  const entriesOnDisk = data.readUInt16LE(eocd + 8);
  const entries = data.readUInt16LE(eocd + 10);
  const centralSize = data.readUInt32LE(eocd + 12);
  const centralOffset = data.readUInt32LE(eocd + 16);
  if (disk !== 0 || centralDisk !== 0 || entriesOnDisk !== entries ||
      entries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff ||
      entries > maxXlsxEntries || centralOffset + centralSize !== eocd) return invalidFile();

  const zipEntries: ZipEntry[] = [];
  const names = new Set<string>();
  let offset = centralOffset;
  let inflatedTotal = 0;
  for (let index = 0; index < entries; index++) {
    if (offset + 46 > data.length || data.readUInt32LE(offset) !== 0x02014b50) return invalidFile();
    const compression = data.readUInt16LE(offset + 10);
    const compressedSize = data.readUInt32LE(offset + 20);
    const uncompressedSize = data.readUInt32LE(offset + 24);
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const localOffset = data.readUInt32LE(offset + 42);
    const end = offset + 46 + nameLength + extraLength + commentLength;
    if (end > data.length || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff ||
        localOffset === 0xffffffff) return invalidFile();
    const name = data.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (uncompressedSize > maxZipEntryBytes) throw new Error('INVALID_SYNC_RECORDS');
    if (names.has(name) || name.includes('\\') || name.split('/').some(part => part === '..' || part === '.')) return invalidFile();
    names.add(name);
    inflatedTotal += uncompressedSize;
    if (!Number.isSafeInteger(inflatedTotal) || inflatedTotal > maxInflatedXlsxBytes) {
      throw new Error('INVALID_SYNC_RECORDS');
    }
    zipEntries.push({ name, compression, compressedSize, uncompressedSize, localOffset });
    offset = end;
  }
  if (offset !== centralOffset + centralSize) return invalidFile();

  const worksheets = zipEntries.filter(entry => /^xl\/worksheets\/sheet[^/]*\.xml$/i.test(entry.name));
  if (!worksheets.length || worksheets.length > maxXlsxSheets) throw new Error('INVALID_SYNC_RECORDS');

  const budget = { cells: 0, merges: 0, dataValidationRanges: 0, dataValidationRows: 0 };
  let actualInflatedTotal = 0;
  for (const entry of zipEntries) {
    if (entry.localOffset + 30 > centralOffset || data.readUInt32LE(entry.localOffset) !== 0x04034b50) return invalidFile();
    const localFlags = data.readUInt16LE(entry.localOffset + 6);
    const localCompression = data.readUInt16LE(entry.localOffset + 8);
    const localNameLength = data.readUInt16LE(entry.localOffset + 26);
    const localExtraLength = data.readUInt16LE(entry.localOffset + 28);
    const localName = data.toString('utf8', entry.localOffset + 30, entry.localOffset + 30 + localNameLength);
    const localCompressedSize = data.readUInt32LE(entry.localOffset + 18);
    const localUncompressedSize = data.readUInt32LE(entry.localOffset + 22);
    if (localName !== entry.name || localCompression !== entry.compression ||
        (!(localFlags & 0x08) && (localCompressedSize !== entry.compressedSize || localUncompressedSize !== entry.uncompressedSize)) ||
        ((localFlags & 0x08) && ((localCompressedSize !== 0 && localCompressedSize !== entry.compressedSize) ||
          (localUncompressedSize !== 0 && localUncompressedSize !== entry.uncompressedSize)))) return invalidFile();
    const contentStart = entry.localOffset + 30 + localNameLength + localExtraLength;
    const contentEnd = contentStart + entry.compressedSize;
    if (contentStart > centralOffset || contentEnd > centralOffset) return invalidFile();
    let xml: Buffer;
    try {
      const compressed = data.subarray(contentStart, contentEnd);
      const outputLimit = entry.uncompressedSize + 1;
      xml = entry.compression === 0 ? compressed : entry.compression === 8
        ? inflateRawSync(compressed, { maxOutputLength: outputLimit })
        : invalidFile();
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE') {
        throw new Error('INVALID_SYNC_RECORDS');
      }
      return invalidFile();
    }
    actualInflatedTotal += xml.length;
    if (xml.length !== entry.uncompressedSize || !Number.isSafeInteger(actualInflatedTotal) ||
        actualInflatedTotal > maxInflatedXlsxBytes) return invalidFile();
    if (worksheets.includes(entry)) {
      validateWorksheetXml(xml, budget);
    }
  }
}

function cellError(cell: { type?: unknown; value?: unknown }): 'FORMULA_CELL' | 'ERROR_CELL' | undefined {
  const value = cell.value;
  if (typeof value === 'object' && value !== null) {
    if ('formula' in value || 'sharedFormula' in value) return 'FORMULA_CELL';
    if ('error' in value) return 'ERROR_CELL';
  }
  // ExcelJS exposes error cells as ValueType.Error (10), but using the value
  // shape above keeps this check independent of its enum implementation.
  if (cell.type === 10) return 'ERROR_CELL';
  return undefined;
}

export async function parseSupplierFile(name: string, data: Buffer): Promise<SupplierRecord[]> {
  if (data.length > maxUploadBytes) throw new Error('INVALID_FILE_SIZE');
  if (/\.json$/i.test(name)) {
    const value = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
    return Array.isArray(value) ? value : value?.records;
  }
  if (!/\.(csv|xlsx)$/i.test(name)) throw new Error('INVALID_FILE_FORMAT');
  if (/\.xlsx$/i.test(name)) inspectXlsxZip(data);
  else validateCsv(data);
  const excel = await import('exceljs');
  const { Workbook, ValueType } = excel.default ?? excel;
  if (!Workbook) throw new Error('INVALID_FILE_FORMAT');
  const workbook = new Workbook();
  try {
    if (/\.csv$/i.test(name)) {
      await workbook.csv.read(Readable.from([data]), { map: (value: string) => value, parserOptions: { maxRows: maxXlsxRows + 1 } });
    } else {
      await workbook.xlsx.load(Uint8Array.from(data).buffer, { ignoreNodes: ['dataValidations'] });
    }
  } catch {
    throw new Error('INVALID_FILE_FORMAT');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount > maxXlsxRows || sheet.columnCount > 64) throw new Error('INVALID_SYNC_RECORDS');
  const headers = new Map<string, number>();
  const rowErrors: SupplierFileRowError[] = [];
  sheet.getRow(1).eachCell((cell, column) => {
    const issue = cellError(cell);
    if (issue) rowErrors.push({ row: 1, column: cell.text.trim() || String(column), code: issue });
    const key = cell.text.trim();
    if (headers.has(key)) throw new Error('INVALID_FILE_HEADERS');
    headers.set(key, column);
  });
  const rows: SupplierRecord[] = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const read = (key: string) => {
      if (!headers.has(key)) return '';
      const cell = row.getCell(headers.get(key)!);
      // Display formats such as 0000 cannot recover the original identifier.
      // effectiveType also covers formulas with cached numeric results.
      if (key === 'catalogNumber' && (typeof cell.value === 'number' || cell.effectiveType === ValueType.Number)) {
        rowErrors.push({ row: index, column: key, code: 'NUMERIC_CATALOG_NUMBER' });
        return '';
      }
      const issue = cellError(cell);
      if (issue) rowErrors.push({ row: index, column: key, code: issue });
      return cell.text.trim();
    };
    const issuesBeforeQuantity = rowErrors.length;
    const quantity = read('supplierQuantity');
    if (quantity && rowErrors.length === issuesBeforeQuantity && !/^\d+$/.test(quantity)) {
      rowErrors.push({ row: index, column: 'supplierQuantity', code: 'INVALID_INVENTORY_QUANTITY' });
    }
    rows.push({
      brand: read('brand'), catalogNumber: read('catalogNumber'), supplierStatus: read('supplierStatus'),
      ...(headers.has('supplierQuantity') ? { supplierQuantity: quantity ? Number(quantity) : null } : {}),
      ...(headers.has('supplierLeadTime') ? { supplierLeadTime: read('supplierLeadTime') || null } : {}),
    });
  });
  if (rowErrors.length) {
    const code = rowErrors.every(error => error.code === 'INVALID_INVENTORY_QUANTITY')
      ? 'INVALID_INVENTORY_QUANTITY' : 'INVALID_SYNC_RECORDS';
    throw new SupplierFileError(code, rowErrors);
  }
  return rows;
}
