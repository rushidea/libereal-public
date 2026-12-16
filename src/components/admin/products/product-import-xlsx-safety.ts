/**
 * Browser-side XLSX boundary checks. Keep this module free of Node built-ins:
 * the product import modal is bundled for the browser.
 */

export const MAX_XLSX_COMPRESSED_BYTES = 5 * 1024 * 1024;
export const MAX_XLSX_EXPANDED_BYTES = 25 * 1024 * 1024;
export const MAX_XLSX_ENTRIES = 512;
export const MAX_XLSX_COMPRESSION_RATIO = 100;
export const MAX_XLSX_ROWS = 10_001;
export const MAX_XLSX_COLUMNS = 64;
export const MAX_XLSX_SHEETS = 16;
const MAX_XLSX_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_WORKBOOK_CELLS = MAX_XLSX_ROWS * MAX_XLSX_COLUMNS;
const MAX_MERGES = 1_024;
const MAX_DATA_VALIDATION_RANGES = 1_024;

const ZIP_LOCAL_FILE = 0x04034b50;
const ZIP_CENTRAL_FILE = 0x02014b50;
const ZIP_END_OF_CENTRAL_DIRECTORY = 0x06054b50;

type ZipEntry = {
  name: string;
  compression: number;
  compressedSize: number;
  expandedSize: number;
  localOffset: number;
};

type WorksheetBudget = {
  cells: number;
  merges: number;
  dataValidationRanges: number;
  dataValidationRows: number;
};

function reject(code = 'INVALID_FILE_FORMAT'): never {
  throw new Error(code);
}

function readU16(view: DataView, offset: number): number {
  if (offset < 0 || offset + 2 > view.byteLength) reject();
  return view.getUint16(offset, true);
}

function readU32(view: DataView, offset: number): number {
  if (offset < 0 || offset + 4 > view.byteLength) reject();
  return view.getUint32(offset, true);
}

function decode(view: DataView, start: number, length: number): string {
  if (start < 0 || length < 0 || start + length > view.byteLength) reject();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(view.buffer, view.byteOffset + start, length));
  } catch {
    reject();
  }
}

function cellReference(value: string): { row: number; column: number } {
  const match = /^\$?([A-Z]+)\$?(\d+)$/i.exec(value.trim());
  if (!match) reject('INVALID_SYNC_RECORDS');
  let column = 0;
  for (const character of match[1].toUpperCase()) {
    column = column * 26 + character.charCodeAt(0) - 64;
    if (column > MAX_XLSX_COLUMNS) reject('INVALID_SYNC_RECORDS');
  }
  const row = Number(match[2]);
  if (!Number.isSafeInteger(row) || row < 1 || row > MAX_XLSX_ROWS || column < 1) {
    reject('INVALID_SYNC_RECORDS');
  }
  return { row, column };
}

function rangeSize(value: string) {
  const parts = value.trim().split(':');
  if (parts.length > 2 || !parts[0]) reject('INVALID_SYNC_RECORDS');
  const first = cellReference(parts[0]);
  const last = cellReference(parts[1] ?? parts[0]);
  if (last.row < first.row || last.column < first.column) reject('INVALID_SYNC_RECORDS');
  const rows = last.row - first.row + 1;
  return { rows, cells: rows * (last.column - first.column + 1) };
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag)?.[1];
}

function positiveInteger(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) reject('INVALID_SYNC_RECORDS');
  const index = Number(value);
  if (!Number.isSafeInteger(index) || index < 1) reject('INVALID_SYNC_RECORDS');
  return index;
}

function inspectWorksheetXml(xml: Uint8Array, budget: WorksheetBudget): void {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(xml);
  let rowCount = 0;
  let nextRow = 1;
  let currentRow = 0;
  let nextColumn = 1;
  const tags = /<(dimension|row|c|col|mergeCell|dataValidation)\b[^<>]*>/gi;
  for (let match = tags.exec(text); match; match = tags.exec(text)) {
    const kind = match[1].toLowerCase();
    const tag = match[0];
    if (kind === 'dimension') {
      const ref = attribute(tag, 'ref');
      if (!ref) reject('INVALID_SYNC_RECORDS');
      rangeSize(ref);
      continue;
    }
    if (kind === 'col') {
      const min = positiveInteger(attribute(tag, 'min'));
      const max = positiveInteger(attribute(tag, 'max'));
      if (max < min || max > MAX_XLSX_COLUMNS) {
        reject('INVALID_SYNC_RECORDS');
      }
      continue;
    }
    if (kind === 'mergecell') {
      const ref = attribute(tag, 'ref');
      if (!ref) reject('INVALID_SYNC_RECORDS');
      budget.merges += 1;
      if (budget.merges > MAX_MERGES) reject('INVALID_SYNC_RECORDS');
      budget.cells += rangeSize(ref).cells;
      if (budget.cells > MAX_WORKBOOK_CELLS) reject('INVALID_SYNC_RECORDS');
      continue;
    }
    if (kind === 'datavalidation') {
      const sqref = attribute(tag, 'sqref');
      if (!sqref) reject('INVALID_SYNC_RECORDS');
      for (const ref of sqref.trim().split(/\s+/)) {
        budget.dataValidationRanges += 1;
        if (budget.dataValidationRanges > MAX_DATA_VALIDATION_RANGES) reject('INVALID_SYNC_RECORDS');
        const { rows, cells } = rangeSize(ref);
        budget.dataValidationRows += rows;
        budget.cells += cells;
        if (budget.dataValidationRows > MAX_XLSX_ROWS || budget.cells > MAX_WORKBOOK_CELLS) reject('INVALID_SYNC_RECORDS');
      }
      continue;
    }
    if (kind === 'row') {
      const explicit = attribute(tag, 'r');
      const row = explicit ? positiveInteger(explicit) : nextRow;
      if (row > MAX_XLSX_ROWS) reject('INVALID_SYNC_RECORDS');
      currentRow = row;
      nextRow = row + 1;
      nextColumn = 1;
      if (++rowCount > MAX_XLSX_ROWS) reject('INVALID_SYNC_RECORDS');
      continue;
    }

    if (currentRow < 1) reject('INVALID_SYNC_RECORDS');
    const explicit = attribute(tag, 'r');
    const reference = explicit ? cellReference(explicit) : { row: currentRow, column: nextColumn };
    if (reference.row !== currentRow) reject('INVALID_SYNC_RECORDS');
    if (reference.column < nextColumn || reference.column > MAX_XLSX_COLUMNS) reject('INVALID_SYNC_RECORDS');
    nextColumn = reference.column + 1;
    budget.cells += 1;
    if (budget.cells > MAX_WORKBOOK_CELLS) reject('INVALID_SYNC_RECORDS');
  }
}

async function inflateRawBounded(compressed: Uint8Array, limit: number): Promise<Uint8Array> {
  let decompressor: DecompressionStream;
  try {
    decompressor = new DecompressionStream('deflate-raw');
  } catch {
    reject('INVALID_FILE_FORMAT');
  }
  let offset = 0;
  const source = new ReadableStream<BufferSource>({
    pull(controller) {
      if (offset >= compressed.byteLength) {
        controller.close();
        return;
      }
      const nextOffset = Math.min(offset + 64 * 1024, compressed.byteLength);
      controller.enqueue(compressed.slice(offset, nextOffset));
      offset = nextOffset;
    },
  });
  const reader = source.pipeThrough(decompressor).getReader();
  const output = new Uint8Array(limit);
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) {
        await reader.cancel();
        reject('INVALID_SYNC_RECORDS');
      }
      output.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (size !== limit) reject('INVALID_SYNC_RECORDS');
  return output;
}

function findEndOfCentralDirectory(view: DataView): number {
  const start = Math.max(0, view.byteLength - 0xffff - 22);
  for (let offset = view.byteLength - 22; offset >= start; offset -= 1) {
    if (readU32(view, offset) === ZIP_END_OF_CENTRAL_DIRECTORY && offset + 22 + readU16(view, offset + 20) === view.byteLength) {
      return offset;
    }
  }
  reject();
}

async function inspectZip(bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength > MAX_XLSX_COMPRESSED_BYTES) reject('INVALID_FILE_SIZE');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEndOfCentralDirectory(view);
  const disk = readU16(view, eocd + 4);
  const centralDisk = readU16(view, eocd + 6);
  const entriesOnDisk = readU16(view, eocd + 8);
  const entries = readU16(view, eocd + 10);
  const centralSize = readU32(view, eocd + 12);
  const centralOffset = readU32(view, eocd + 16);
  if (disk !== 0 || centralDisk !== 0 || entriesOnDisk !== entries || entries === 0xffff ||
      centralSize === 0xffffffff || centralOffset === 0xffffffff || entries === 0 || entries > MAX_XLSX_ENTRIES ||
      centralOffset + centralSize !== eocd) reject();

  const zipEntries: ZipEntry[] = [];
  const names = new Set<string>();
  let offset = centralOffset;
  let totalExpanded = 0;
  let totalCompressed = 0;
  for (let index = 0; index < entries; index += 1) {
    if (offset + 46 > eocd || readU32(view, offset) !== ZIP_CENTRAL_FILE) reject();
    const compression = readU16(view, offset + 10);
    const compressedSize = readU32(view, offset + 20);
    const expandedSize = readU32(view, offset + 24);
    const nameLength = readU16(view, offset + 28);
    const extraLength = readU16(view, offset + 30);
    const commentLength = readU16(view, offset + 32);
    const localOffset = readU32(view, offset + 42);
    const end = offset + 46 + nameLength + extraLength + commentLength;
    if (end > eocd || compressedSize === 0xffffffff || expandedSize === 0xffffffff || localOffset === 0xffffffff) reject();
    const name = decode(view, offset + 46, nameLength);
    if (!name || name.startsWith('/') || name.includes('\\') || names.has(name) || name.split('/').some(part => part === '.' || part === '..')) reject();
    if (expandedSize > MAX_XLSX_ENTRY_BYTES) reject('INVALID_SYNC_RECORDS');
    if (expandedSize > MAX_XLSX_COMPRESSION_RATIO * Math.max(1, compressedSize)) reject('INVALID_SYNC_RECORDS');
    names.add(name);
    totalExpanded += expandedSize;
    totalCompressed += compressedSize;
    if (!Number.isSafeInteger(totalExpanded) || totalExpanded > MAX_XLSX_EXPANDED_BYTES || !Number.isSafeInteger(totalCompressed)) {
      reject('INVALID_SYNC_RECORDS');
    }
    zipEntries.push({ name, compression, compressedSize, expandedSize, localOffset });
    offset = end;
  }
  if (offset !== centralOffset + centralSize || totalCompressed === 0 || totalExpanded / totalCompressed > MAX_XLSX_COMPRESSION_RATIO) {
    reject('INVALID_SYNC_RECORDS');
  }

  const worksheets = zipEntries.filter(entry => /^xl\/worksheets\/sheet[^/]*\.xml$/i.test(entry.name));
  if (!worksheets.length || worksheets.length > MAX_XLSX_SHEETS) reject('INVALID_SYNC_RECORDS');

  const budget = { cells: 0, merges: 0, dataValidationRanges: 0, dataValidationRows: 0 };
  for (const entry of zipEntries) {
    if (entry.localOffset + 30 > centralOffset || readU32(view, entry.localOffset) !== ZIP_LOCAL_FILE) reject();
    const localFlags = readU16(view, entry.localOffset + 6);
    const localCompression = readU16(view, entry.localOffset + 8);
    const localNameLength = readU16(view, entry.localOffset + 26);
    const localExtraLength = readU16(view, entry.localOffset + 28);
    const localNameEnd = entry.localOffset + 30 + localNameLength;
    const contentStart = localNameEnd + localExtraLength;
    const contentEnd = contentStart + entry.compressedSize;
    if (localNameEnd > centralOffset || contentStart > centralOffset || contentEnd > centralOffset ||
        decode(view, entry.localOffset + 30, localNameLength) !== entry.name) reject();
    const localCompressedSize = readU32(view, entry.localOffset + 18);
    const localExpandedSize = readU32(view, entry.localOffset + 22);
    if (localCompression !== entry.compression || (!(localFlags & 0x08) &&
        (localCompressedSize !== entry.compressedSize || localExpandedSize !== entry.expandedSize)) ||
        ((localFlags & 0x08) && ((localCompressedSize !== 0 && localCompressedSize !== entry.compressedSize) ||
          (localExpandedSize !== 0 && localExpandedSize !== entry.expandedSize)))) reject();

    const compressed = bytes.subarray(contentStart, contentEnd);
    const expanded = entry.compression === 0
      ? compressed
      : entry.compression === 8
        ? await inflateRawBounded(compressed, entry.expandedSize)
        : reject('INVALID_FILE_FORMAT');
    if (expanded.byteLength !== entry.expandedSize) reject('INVALID_SYNC_RECORDS');
    if (worksheets.includes(entry)) inspectWorksheetXml(expanded, budget);
  }
}

export async function inspectProductImportXlsx(bytes: ArrayBuffer | Uint8Array): Promise<void> {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  await inspectZip(input);
}

export function assertProductImportWorksheetBounds(worksheet: {
  rowCount: number;
  columnCount: number;
}): void {
  if (!Number.isSafeInteger(worksheet.rowCount) || worksheet.rowCount < 0 || worksheet.rowCount > MAX_XLSX_ROWS ||
      !Number.isSafeInteger(worksheet.columnCount) || worksheet.columnCount < 0 || worksheet.columnCount > MAX_XLSX_COLUMNS) {
    reject('INVALID_SYNC_RECORDS');
  }
}
