import { inflateRawSync } from 'node:zlib';

import {
  maxInflatedXlsxBytes,
  maxUploadBytes,
  maxXlsxRows,
  maxXlsxSheets,
} from './inventory/supplier-file';
import {
  parsePricingAdjustmentImport,
  type PricingAdjustmentImportFailure,
  type PricingAdjustmentImportSuccess,
  type PricingAdjustmentSheetMetadata,
} from './pricing-adjustment-import';

/**
 * The pricing import endpoint deliberately shares the inventory upload limits.
 * Keep the limits here as named aliases so this parser cannot drift from the
 * already reviewed ZIP/CSV boundary policy.
 */
const MAX_UPLOAD_BYTES = maxUploadBytes;
const MAX_INFLATED_XLSX_BYTES = maxInflatedXlsxBytes;
const MAX_XLSX_SHEETS = maxXlsxSheets;
const MAX_XLSX_ROWS = maxXlsxRows;
const MAX_XLSX_COLUMNS = 64;
const MAX_XLSX_ENTRIES = 512;
const MAX_WORKBOOK_CELLS = MAX_XLSX_COLUMNS * MAX_XLSX_ROWS;
const MAX_DATA_VALIDATION_RANGES = 1024;
const MAX_DATA_VALIDATION_ROWS = MAX_XLSX_ROWS;
const MAX_MERGES = 1024;
const MAX_ZIP_ENTRY_BYTES = 8 * 1024 * 1024;

const EMPTY_METADATA: PricingAdjustmentSheetMetadata = {
  sheets: [],
  selectedSheet: '',
  detectedHeaderRow: 0,
};

type ZipEntry = {
  name: string;
  compression: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
};

type WorksheetBudget = {
  cells: number;
  merges: number;
  dataValidationRanges: number;
  dataValidationRows: number;
};

type ParseOptions = {
  sheetName?: string;
  sheetIndex?: number;
  selectedBrand?: string;
};

function invalidFile(code = 'INVALID_FILE_FORMAT'): never {
  throw new Error(code);
}

function cellReference(value: string): { row: number; column: number } {
  const match = /^\$?([A-Z]+)\$?(\d+)$/i.exec(value.trim());
  if (!match) throw new Error('INVALID_SYNC_RECORDS');

  let column = 0;
  for (const character of match[1].toUpperCase()) {
    column = column * 26 + character.charCodeAt(0) - 64;
  }
  const row = Number(match[2]);
  if (!Number.isSafeInteger(row) || row < 1 || row > MAX_XLSX_ROWS || column < 1 || column > MAX_XLSX_COLUMNS) {
    throw new Error('INVALID_SYNC_RECORDS');
  }
  return { row, column };
}

/**
 * Parse CSV without coercing values and without discarding physical blank
 * rows. The latter matters because the pricing parser's ten-row header scan
 * is based on spreadsheet row numbers.
 */
function parseCsvRowsPreservingRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  if (!text) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let endedWithLineBreak = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    endedWithLineBreak = false;
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ',') {
      if (row.length >= MAX_XLSX_COLUMNS - 1) invalidFile('INVALID_SYNC_RECORDS');
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      row.push(field);
      if (rows.length >= MAX_XLSX_ROWS) invalidFile('INVALID_SYNC_RECORDS');
      rows.push(row);
      row = [];
      field = '';
      endedWithLineBreak = true;
      if (character === '\r' && text[index + 1] === '\n') index += 1;
    } else {
      field += character;
    }
  }

  if (quoted) invalidFile();
  // A terminal line break already completed its physical row; do not add an
  // artificial extra row. An input consisting only of line breaks was handled
  // above and intentionally retains those blank physical rows.
  if (!endedWithLineBreak || row.length > 0 || field.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function validateWorksheetXml(xml: Buffer, budget: WorksheetBudget): void {
  const text = xml.toString('utf8');
  let rows = 0;

  for (const [tag, kind] of text.matchAll(/<(row|c|mergeCell|dimension|dataValidation)\b[^<>]*>/gi)) {
    const type = kind.toLowerCase();
    if (type === 'row' || type === 'c') {
      if (type === 'row' && ++rows > MAX_XLSX_ROWS) throw new Error('INVALID_SYNC_RECORDS');
      if (type === 'c' && ++budget.cells > MAX_WORKBOOK_CELLS) throw new Error('INVALID_SYNC_RECORDS');
      const reference = /\sr\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
      if (!reference) invalidFile('INVALID_SYNC_RECORDS');
      cellReference(type === 'row' ? `A${reference}` : reference);
      continue;
    }

    if (type === 'datavalidation') {
      // ExcelJS may expand these ranges while loading. Validate their bounds
      // even though the loader is instructed to ignore the node itself.
      const sqref = /\ssqref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.trim();
      if (!sqref) throw new Error('INVALID_SYNC_RECORDS');
      for (const reference of sqref.split(/\s+/)) {
        const range = reference.split(':');
        if (range.length > 2 || !range[0]) throw new Error('INVALID_SYNC_RECORDS');
        const [first, last = first] = range.map(cellReference);
        if (last.row < first.row || last.column < first.column) throw new Error('INVALID_SYNC_RECORDS');
        const height = last.row - first.row + 1;
        const width = last.column - first.column + 1;
        budget.dataValidationRanges += 1;
        budget.dataValidationRows += height;
        budget.cells += height * width;
        if (budget.dataValidationRanges > MAX_DATA_VALIDATION_RANGES ||
            budget.dataValidationRows > MAX_DATA_VALIDATION_ROWS ||
            budget.cells > MAX_WORKBOOK_CELLS) {
          throw new Error('INVALID_SYNC_RECORDS');
        }
      }
      continue;
    }

    const range = /\sref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.split(':');
    if (!range || range.length > 2) throw new Error('INVALID_SYNC_RECORDS');
    const [first, last = first] = range.map(cellReference);
    if (type === 'mergecell') {
      budget.merges += 1;
      budget.cells += (Math.abs(last.row - first.row) + 1) * (Math.abs(last.column - first.column) + 1);
      if (budget.merges > MAX_MERGES || budget.cells > MAX_WORKBOOK_CELLS) {
        throw new Error('INVALID_SYNC_RECORDS');
      }
    }
  }
}

/**
 * Validate ZIP structure and inflate each entry only within the declared and
 * cumulative limits. ExcelJS must not see attacker-controlled ZIP metadata
 * until this check has completed.
 */
function inspectXlsxZip(data: Buffer): void {
  const start = Math.max(0, data.length - 0xffff - 22);
  let eocd = -1;
  for (let offset = data.length - 22; offset >= start; offset -= 1) {
    if (offset >= 0 && offset + 22 <= data.length && data.readUInt32LE(offset) === 0x06054b50 &&
        offset + 22 + data.readUInt16LE(offset + 20) === data.length) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0 || eocd + 22 > data.length) invalidFile();

  const disk = data.readUInt16LE(eocd + 4);
  const centralDisk = data.readUInt16LE(eocd + 6);
  const entriesOnDisk = data.readUInt16LE(eocd + 8);
  const entries = data.readUInt16LE(eocd + 10);
  const centralSize = data.readUInt32LE(eocd + 12);
  const centralOffset = data.readUInt32LE(eocd + 16);
  if (disk !== 0 || centralDisk !== 0 || entriesOnDisk !== entries ||
      entries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff ||
      entries > MAX_XLSX_ENTRIES || centralOffset + centralSize !== eocd) {
    invalidFile();
  }

  const zipEntries: ZipEntry[] = [];
  const names = new Set<string>();
  let offset = centralOffset;
  let declaredInflatedTotal = 0;
  for (let index = 0; index < entries; index += 1) {
    if (offset + 46 > data.length || data.readUInt32LE(offset) !== 0x02014b50) invalidFile();
    const compression = data.readUInt16LE(offset + 10);
    const compressedSize = data.readUInt32LE(offset + 20);
    const uncompressedSize = data.readUInt32LE(offset + 24);
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const localOffset = data.readUInt32LE(offset + 42);
    const end = offset + 46 + nameLength + extraLength + commentLength;
    if (end > data.length || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      invalidFile();
    }

    const name = data.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (name.startsWith('/') || names.has(name) || name.includes('\\') || name.split('/').some((part) => part === '..' || part === '.')) {
      invalidFile();
    }
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES) throw new Error('INVALID_SYNC_RECORDS');
    names.add(name);
    declaredInflatedTotal += uncompressedSize;
    if (!Number.isSafeInteger(declaredInflatedTotal) || declaredInflatedTotal > MAX_INFLATED_XLSX_BYTES) {
      throw new Error('INVALID_SYNC_RECORDS');
    }
    zipEntries.push({ name, compression, compressedSize, uncompressedSize, localOffset });
    offset = end;
  }
  if (offset !== centralOffset + centralSize) invalidFile();

  const worksheets = zipEntries.filter((entry) => /^xl\/worksheets\/sheet[^/]*\.xml$/i.test(entry.name));
  if (worksheets.length === 0 || worksheets.length > MAX_XLSX_SHEETS) throw new Error('INVALID_SYNC_RECORDS');

  const budget: WorksheetBudget = { cells: 0, merges: 0, dataValidationRanges: 0, dataValidationRows: 0 };
  let actualInflatedTotal = 0;
  for (const entry of zipEntries) {
    if (entry.localOffset + 30 > centralOffset || entry.localOffset + 30 > data.length ||
        data.readUInt32LE(entry.localOffset) !== 0x04034b50) invalidFile();

    const localFlags = data.readUInt16LE(entry.localOffset + 6);
    const localCompression = data.readUInt16LE(entry.localOffset + 8);
    const localNameLength = data.readUInt16LE(entry.localOffset + 26);
    const localExtraLength = data.readUInt16LE(entry.localOffset + 28);
    const localNameEnd = entry.localOffset + 30 + localNameLength;
    if (localNameEnd + localExtraLength > centralOffset || localNameEnd + localExtraLength > data.length) invalidFile();
    const localName = data.toString('utf8', entry.localOffset + 30, localNameEnd);
    const localCompressedSize = data.readUInt32LE(entry.localOffset + 18);
    const localUncompressedSize = data.readUInt32LE(entry.localOffset + 22);
    if (localName !== entry.name || localCompression !== entry.compression ||
        (!(localFlags & 0x08) && (localCompressedSize !== entry.compressedSize || localUncompressedSize !== entry.uncompressedSize)) ||
        ((localFlags & 0x08) && ((localCompressedSize !== 0 && localCompressedSize !== entry.compressedSize) ||
          (localUncompressedSize !== 0 && localUncompressedSize !== entry.uncompressedSize)))) {
      invalidFile();
    }

    const contentStart = localNameEnd + localExtraLength;
    const contentEnd = contentStart + entry.compressedSize;
    if (contentStart > centralOffset || contentEnd > centralOffset || contentEnd < contentStart) invalidFile();

    let xml: Buffer;
    try {
      const compressed = data.subarray(contentStart, contentEnd);
      const outputLimit = entry.uncompressedSize + 1;
      xml = entry.compression === 0
        ? compressed
        : entry.compression === 8
          ? inflateRawSync(compressed, { maxOutputLength: outputLimit })
          : invalidFile();
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ERR_BUFFER_TOO_LARGE') {
        throw new Error('INVALID_SYNC_RECORDS');
      }
      invalidFile();
    }

    actualInflatedTotal += xml.length;
    if (xml.length !== entry.uncompressedSize || !Number.isSafeInteger(actualInflatedTotal) ||
        actualInflatedTotal > MAX_INFLATED_XLSX_BYTES) invalidFile('INVALID_SYNC_RECORDS');
    if (worksheets.includes(entry)) validateWorksheetXml(xml, budget);
  }
}

function metadataForSheets(sheets: string[], selectedSheet = ''): PricingAdjustmentSheetMetadata {
  return { sheets, selectedSheet, detectedHeaderRow: 0 };
}

function failure(code: string, metadata: PricingAdjustmentSheetMetadata, error = code): PricingAdjustmentImportFailure {
  return { ok: false, code, error, metadata };
}

function errorCode(error: unknown): string {
  if (error instanceof Error && /^[A-Z][A-Z0-9_]+$/.test(error.message)) return error.message;
  return 'INVALID_FILE_FORMAT';
}

function selectSheet<T extends { name: string }>(
  workbook: { worksheets: T[] },
  options: ParseOptions,
): { sheet?: T; metadata: PricingAdjustmentSheetMetadata; failure?: PricingAdjustmentImportFailure } {
  const sheets = workbook.worksheets.map((worksheet) => worksheet.name);
  let selectedIndex = 0;

  if (options.sheetName != null && options.sheetName !== '') {
    selectedIndex = sheets.indexOf(options.sheetName);
    if (selectedIndex < 0) {
      return { metadata: metadataForSheets(sheets), failure: failure('SHEET_NOT_FOUND', metadataForSheets(sheets), '未找到指定工作表。') };
    }
    if (options.sheetIndex != null && options.sheetIndex !== selectedIndex) {
      const metadata = metadataForSheets(sheets, sheets[selectedIndex]);
      return { metadata, failure: failure('SHEET_SELECTION_CONFLICT', metadata, '工作表名称与序号不一致。') };
    }
  } else if (options.sheetIndex != null) {
    if (!Number.isInteger(options.sheetIndex) || options.sheetIndex < 0 || options.sheetIndex >= sheets.length) {
      const metadata = metadataForSheets(sheets);
      return { metadata, failure: failure('SHEET_NOT_FOUND', metadata, '未找到指定工作表。') };
    }
    selectedIndex = options.sheetIndex;
  }

  const selectedSheet = sheets[selectedIndex] ?? '';
  const metadata = metadataForSheets(sheets, selectedSheet);
  return { sheet: workbook.worksheets[selectedIndex], metadata };
}

function worksheetRows(sheet: {
  rowCount: number;
  columnCount: number;
  getRow(index: number): { values: unknown };
}): unknown[][] {
  if (sheet.rowCount > MAX_XLSX_ROWS || sheet.columnCount > MAX_XLSX_COLUMNS) throw new Error('INVALID_SYNC_RECORDS');
  const rows: unknown[][] = [];
  for (let index = 1; index <= sheet.rowCount; index += 1) {
    const values = sheet.getRow(index).values;
    rows.push(Array.isArray(values) ? Array.from(values.slice(1), value => value ?? null) : []);
  }
  return rows;
}

/**
 * Parse a pricing adjustment upload without letting ExcelJS materialize an
 * unbounded ZIP/worksheet. All malformed input is represented as a failure
 * result so callers can safely return it from an API route.
 */
export async function parsePricingAdjustmentFile(
  name: string,
  data: Buffer,
  options: ParseOptions = {},
): Promise<PricingAdjustmentImportSuccess | PricingAdjustmentImportFailure> {
  let metadata: PricingAdjustmentSheetMetadata = EMPTY_METADATA;
  try {
    if (!Buffer.isBuffer(data)) return failure('INVALID_FILE_FORMAT', metadata);
    if (data.length > MAX_UPLOAD_BYTES) return failure('INVALID_FILE_SIZE', metadata, '文件超过大小限制。');

    const filename = name.trim().toLowerCase();
    if (/\.csv$/.test(filename)) {
      metadata = metadataForSheets(['CSV'], 'CSV');
      if (options.sheetName != null && options.sheetName !== '' && options.sheetName !== 'CSV') {
        return failure('SHEET_NOT_FOUND', metadata, '未找到指定工作表。');
      }
      if (options.sheetIndex != null && (!Number.isInteger(options.sheetIndex) || options.sheetIndex !== 0)) {
        return failure('SHEET_NOT_FOUND', metadata, '未找到指定工作表。');
      }
      const rows = parseCsvRowsPreservingRows(new TextDecoder('utf-8', { fatal: true }).decode(data));
      if (rows.length > MAX_XLSX_ROWS) return failure('INVALID_SYNC_RECORDS', metadata);
      return parsePricingAdjustmentImport(rows, {
        selectedBrand: options.selectedBrand,
        strict: true,
        metadata,
      });
    }
    if (!/\.xlsx$/.test(filename)) return failure('INVALID_FILE_FORMAT', metadata, '仅支持 XLSX 或 CSV 文件。');

    inspectXlsxZip(data);
    const excel = await import('exceljs');
    const { Workbook } = excel.default ?? excel;
    if (!Workbook) return failure('INVALID_FILE_FORMAT', metadata);
    const workbook = new Workbook();
    try {
      await workbook.xlsx.load(Uint8Array.from(data).buffer, { ignoreNodes: ['dataValidations'] });
    } catch {
      return failure('INVALID_FILE_FORMAT', metadata);
    }
    if (!workbook.worksheets.length) return failure('INVALID_FILE_FORMAT', metadata);

    const selected = selectSheet(workbook, options);
    metadata = selected.metadata;
    if (selected.failure) return selected.failure;
    if (!selected.sheet) return failure('INVALID_FILE_FORMAT', metadata);

    const rows = worksheetRows(selected.sheet);
    return parsePricingAdjustmentImport(rows, {
      selectedBrand: options.selectedBrand,
      strict: true,
      metadata,
    });
  } catch (error) {
    const code = errorCode(error);
    return failure(code, metadata, code === 'INVALID_FILE_FORMAT' ? '表格文件格式无效。' : code);
  }
}
