// @vitest-environment node
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { parsePricingAdjustmentFile } from '@/lib/pricing-adjustment-upload';

async function workbookBytes(setup: (workbook: ExcelJS.Workbook) => void): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  setup(workbook);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function validationRange(sheet: ExcelJS.Worksheet, reference: string): void {
  const worksheet = sheet as ExcelJS.Worksheet & {
    dataValidations: { add(range: string, rule: ExcelJS.DataValidation): void };
  };
  worksheet.dataValidations.add(reference, { type: 'whole', operator: 'greaterThan', formulae: [0] });
}

describe('pricing adjustment upload parser', () => {
  it('keeps CSV catalog numbers as text, including leading zeroes', async () => {
    const parsed = await parsePricingAdjustmentFile(
      'adjustments.csv',
      Buffer.from('品牌,货号,当前价格\nMock,000123,88\n', 'utf8'),
      { selectedBrand: 'Mock' },
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows[0]).toMatchObject({ catalogNumber: '000123', price: 88 });
    expect(parsed.metadata).toEqual({ sheets: ['CSV'], selectedSheet: 'CSV', detectedHeaderRow: 1 });
  });

  it('preserves physical blank CSV rows for the ten-row header scan', async () => {
    const csv = `${'\n'.repeat(9)}品牌,货号,市场价格\nCST,CSV-TOP10,10`;
    const parsed = await parsePricingAdjustmentFile('adjustments.csv', Buffer.from(csv, 'utf8'), { selectedBrand: 'Mock' });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata).toMatchObject({ detectedHeaderRow: 10 });
    expect(parsed.rows[0]).toMatchObject({ rowNumber: 11, catalogNumber: 'CSV-TOP10' });
  });

  it('finds a header in the tenth physical row and reports one-based metadata', async () => {
    const data = await workbookBytes((workbook) => {
      const sheet = workbook.addWorksheet('pricing');
      for (let row = 1; row <= 9; row += 1) sheet.getCell(`A${row}`).value = `说明${row}`;
      sheet.addRow(['品牌', '货号', '市场价格']);
      sheet.addRow(['Mock', 'CAT-10', 10]);
    });

    const parsed = await parsePricingAdjustmentFile('adjustments.xlsx', data, { selectedBrand: 'Mock' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata).toEqual({ sheets: ['pricing'], selectedSheet: 'pricing', detectedHeaderRow: 10 });
    expect(parsed.rows[0].rowNumber).toBe(11);
  });

  it('validates the single CSV sheet selection', async () => {
    const data = Buffer.from('品牌,货号,当前价格\nCST,CSV-1,1\n', 'utf8');
    await expect(parsePricingAdjustmentFile('adjustments.csv', data, { sheetIndex: 1 })).resolves.toMatchObject({
      ok: false,
      code: 'SHEET_NOT_FOUND',
    });
    await expect(parsePricingAdjustmentFile('adjustments.csv', data, { sheetName: 'other' })).resolves.toMatchObject({
      ok: false,
      code: 'SHEET_NOT_FOUND',
    });
  });

  it('selects a worksheet by zero-based index or exact name', async () => {
    const data = await workbookBytes((workbook) => {
      workbook.addWorksheet('first').addRows([
        ['品牌', '货号', '市场价格'],
        ['Mock', 'FIRST', 1],
      ]);
      workbook.addWorksheet('second').addRows([
        ['品牌', '货号', '市场价格'],
        ['Mock', 'SECOND', 2],
      ]);
    });

    const byIndex = await parsePricingAdjustmentFile('adjustments.xlsx', data, { sheetIndex: 1, selectedBrand: 'Mock' });
    expect(byIndex.ok).toBe(true);
    if (!byIndex.ok) return;
    expect(byIndex.rows[0].catalogNumber).toBe('SECOND');
    expect(byIndex.metadata).toMatchObject({ sheets: ['first', 'second'], selectedSheet: 'second' });

    const byName = await parsePricingAdjustmentFile('adjustments.xlsx', data, { sheetName: 'first', selectedBrand: 'Mock' });
    expect(byName.ok).toBe(true);
    if (!byName.ok) return;
    expect(byName.rows[0].catalogNumber).toBe('FIRST');
    expect(byName.metadata).toMatchObject({ sheets: ['first', 'second'], selectedSheet: 'first' });
  });

  it('rejects an Excel numeric catalog number with the raw cell type', async () => {
    const data = await workbookBytes((workbook) => {
      workbook.addWorksheet('pricing').addRows([
        ['品牌', '货号', '市场价格'],
        ['Mock', 1, 88],
      ]);
      workbook.worksheets[0].getCell('B2').numFmt = '0000';
    });

    const parsed = await parsePricingAdjustmentFile('adjustments.xlsx', data, { selectedBrand: 'Mock' });
    expect(parsed.ok).toBe(false);
    expect(parsed).toMatchObject({
      code: 'NUMERIC_CATALOG_NUMBER',
      rowErrors: [{ row: 2, column: '货号', code: 'NUMERIC_CATALOG_NUMBER' }],
    });
  });

  it('rejects an Excel formula from its raw formula object instead of its cached result', async () => {
    const data = await workbookBytes((workbook) => {
      const sheet = workbook.addWorksheet('pricing');
      sheet.addRows([
        ['品牌', '货号', '市场价格'],
        ['Mock', 'CAT-FORMULA', null],
      ]);
      sheet.getCell('C2').value = { formula: '1+1', result: 88 };
    });

    const parsed = await parsePricingAdjustmentFile('adjustments.xlsx', data, { selectedBrand: 'Mock' });
    expect(parsed.ok).toBe(false);
    expect(parsed).toMatchObject({
      code: 'FORMULA_CELL',
      rowErrors: [{ row: 2, column: '市场价格', code: 'FORMULA_CELL' }],
    });
  });

  it('rejects malformed ZIP boundaries and oversized worksheet validation ranges', async () => {
    await expect(parsePricingAdjustmentFile('adjustments.xlsx', Buffer.from('PK\x03\x04'))).resolves.toMatchObject({
      ok: false,
      code: 'INVALID_FILE_FORMAT',
    });

    const data = await workbookBytes((workbook) => {
      const sheet = workbook.addWorksheet('pricing');
      sheet.addRows([
        ['品牌', '货号', '市场价格'],
        ['Mock', 'CAT-1', 1],
      ]);
      validationRange(sheet, 'C2:C10002');
    });
    await expect(parsePricingAdjustmentFile('adjustments.xlsx', data)).resolves.toMatchObject({
      ok: false,
      code: 'INVALID_SYNC_RECORDS',
    });
  });

  it('rejects worksheet and merge dimensions before loading unbounded rows', async () => {
    const sheets = await workbookBytes((workbook) => {
      for (let index = 0; index < 17; index += 1) {
        workbook.addWorksheet(`sheet-${index}`).addRow(['品牌', '货号', '市场价格']);
      }
    });
    await expect(parsePricingAdjustmentFile('adjustments.xlsx', sheets)).resolves.toMatchObject({
      ok: false,
      code: 'INVALID_SYNC_RECORDS',
    });

    const merged = await workbookBytes((workbook) => {
      const sheet = workbook.addWorksheet('pricing');
      sheet.mergeCells('A1:B10002');
    });
    await expect(parsePricingAdjustmentFile('adjustments.xlsx', merged)).resolves.toMatchObject({
      ok: false,
      code: 'INVALID_SYNC_RECORDS',
    });
  });
});

it('bounds actual decompression even when ZIP metadata understates the worksheet size', async () => {
  const data = await workbookBytes(workbook => {
    workbook.addWorksheet('pricing').addRows([['货号', '售价'], ['0001', 10]]);
  });
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  const local = data.indexOf(name) - 30;
  const central = data.lastIndexOf(name) - 46;
  expect(data.readUInt32LE(local)).toBe(0x04034b50);
  expect(data.readUInt32LE(central)).toBe(0x02014b50);
  data.writeUInt32LE(32, local + 22);
  data.writeUInt32LE(32, central + 24);
  await expect(parsePricingAdjustmentFile('test.xlsx', data)).resolves.toMatchObject({ ok: false, code: 'INVALID_SYNC_RECORDS' });
});

it('rejects extra columns and out-of-range CSV records before materializing the sheet', async () => {
  for (const csv of [','.repeat(64), '\n'.repeat(10002)]) {
    await expect(parsePricingAdjustmentFile('test.csv', Buffer.from(csv))).resolves.toMatchObject({ ok: false, code: 'INVALID_SYNC_RECORDS' });
  }
});
