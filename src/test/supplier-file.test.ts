// @vitest-environment node
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { parseSupplierFile } from '@/lib/inventory/supplier-file';

// ExcelJS supports range validation at runtime but only types cell-level validation.
function validateRange(sheet: ExcelJS.Worksheet, ref: string) {
  const worksheet = sheet as ExcelJS.Worksheet & {
    dataValidations: { add(range: string, rule: ExcelJS.DataValidation): void };
  };
  worksheet.dataValidations.add(ref, { type: 'whole', operator: 'greaterThan', formulae: [0] });
}

async function workbookBytes(rows: unknown[][], sheets = 1) {
  const workbook = new ExcelJS.Workbook();
  for (let index = 0; index < sheets; index++) {
    workbook.addWorksheet(`sheet-${index + 1}`).addRows(rows);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('supplier file safety and cell semantics', () => {
  it('keeps numeric zero and distinguishes it from a blank quantity', async () => {
    const data = await workbookBytes([
      ['brand', 'catalogNumber', 'supplierStatus', 'supplierQuantity'],
      ['Mock', '0001', 'limited', 0],
      ['Mock', '0002', 'in_stock', ''],
    ]);
    await expect(parseSupplierFile('feed.xlsx', data)).resolves.toEqual([
      { brand: 'Mock', catalogNumber: '0001', supplierStatus: 'limited', supplierQuantity: 0 },
      { brand: 'Mock', catalogNumber: '0002', supplierStatus: 'in_stock', supplierQuantity: null },
    ]);
  });

  it('rejects formula cells with row and column details', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('feed');
    sheet.addRows([
      ['brand', 'catalogNumber', 'supplierStatus', 'supplierQuantity'],
      ['Mock', '0001', 'limited', { formula: '1-1', result: 0 }],
    ]);
    const data = Buffer.from(await workbook.xlsx.writeBuffer());
    await expect(parseSupplierFile('feed.xlsx', data)).rejects.toMatchObject({
      message: 'INVALID_SYNC_RECORDS',
      rowErrors: [{ row: 2, column: 'supplierQuantity', code: 'FORMULA_CELL' }],
    });
  });

  it('rejects error cells with row details', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('feed');
    sheet.addRows([
      ['brand', 'catalogNumber', 'supplierStatus', 'supplierQuantity'],
      ['Mock', '0001', 'limited', { error: '#VALUE!' }],
    ]);
    const data = Buffer.from(await workbook.xlsx.writeBuffer());
    await expect(parseSupplierFile('feed.xlsx', data)).rejects.toMatchObject({
      message: 'INVALID_SYNC_RECORDS',
      rowErrors: [{ row: 2, column: 'supplierQuantity', code: 'ERROR_CELL' }],
    });
  });

  it('rejects compressed XML over the inflation limit before loading the workbook', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('feed');
    sheet.addRow(['brand', 'catalogNumber', 'supplierStatus']);
    sheet.addRow(['x'.repeat(8 * 1024 * 1024 + 1), '0001', 'limited']);
    const data = Buffer.from(await workbook.xlsx.writeBuffer({ useSharedStrings: false }));
    expect(data.length).toBeLessThan(1024 * 1024);
    await expect(parseSupplierFile('feed.xlsx', data)).rejects.toThrow(/INVALID_(SYNC_RECORDS|FILE_FORMAT)/);
  });

  it('bounds CSV dimensions before creating worksheet objects', async () => {
    await expect(parseSupplierFile('feed.csv', Buffer.from('x\n'.repeat(10002)))).rejects.toThrow('INVALID_SYNC_RECORDS');
    await expect(parseSupplierFile('feed.csv', Buffer.from(','.repeat(64)))).rejects.toThrow('INVALID_SYNC_RECORDS');
    await expect(parseSupplierFile('feed.csv', Buffer.from('brand,catalogNumber,supplierStatus\n"one,two",0001,limited')))
      .resolves.toMatchObject([{ brand: 'one,two', catalogNumber: '0001' }]);
  });

  it('rejects worksheets over the row cap before ExcelJS workbook loading', async () => {
    const rows: unknown[][] = [['brand', 'catalogNumber', 'supplierStatus']];
    for (let index = 0; index < 10001; index++) rows.push(['Mock', `000${index}`, 'in_stock']);
    const data = await workbookBytes(rows);
    await expect(parseSupplierFile('feed.xlsx', data)).rejects.toThrow('INVALID_SYNC_RECORDS');
  });

  it('rejects validation ranges beyond the row cap while accepting a valid two-row workbook', async () => {
    const build = async (sqref: string) => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('feed');
      sheet.addRows([
        ['brand', 'catalogNumber', 'supplierStatus', 'supplierQuantity'],
        ['Mock', '0001', 'limited', 0],
      ]);
      validateRange(sheet, sqref);
      return Buffer.from(await workbook.xlsx.writeBuffer());
    };
    await expect(parseSupplierFile('feed.xlsx', await build('D2:D10003')))
      .rejects.toThrow('INVALID_SYNC_RECORDS');
    await expect(parseSupplierFile('feed.xlsx', await build('D2:D10001')))
      .resolves.toEqual([{ brand: 'Mock', catalogNumber: '0001', supplierStatus: 'limited', supplierQuantity: 0 }]);
  });

  it('counts multiple validation references against cumulative row and cell budgets', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('feed');
    sheet.addRows([
      ['brand', 'catalogNumber', 'supplierStatus', 'supplierQuantity'],
      ['Mock', '0001', 'limited', 0],
    ]);
    validateRange(sheet, 'D2:D6001');
    validateRange(sheet, 'E2:E6001');
    await expect(parseSupplierFile('feed.xlsx', Buffer.from(await workbook.xlsx.writeBuffer())))
      .rejects.toThrow('INVALID_SYNC_RECORDS');
  });

  it('rejects workbooks with too many worksheets before ExcelJS workbook loading', async () => {
    const data = await workbookBytes([['brand', 'catalogNumber', 'supplierStatus'], ['Mock', '0001', 'in_stock']], 17);
    await expect(parseSupplierFile('feed.xlsx', data)).rejects.toThrow('INVALID_SYNC_RECORDS');
  });

  it('bounds cumulative merge processing across otherwise small worksheets', async () => {
    const workbook = new ExcelJS.Workbook();
    for (const name of ['a', 'b']) {
      const sheet = workbook.addWorksheet(name);
      for (let row = 1; row <= 513; row++) sheet.mergeCells(row, 1, row, 2);
    }
    await expect(parseSupplierFile('feed.xlsx', Buffer.from(await workbook.xlsx.writeBuffer())))
      .rejects.toThrow('INVALID_SYNC_RECORDS');
  });

  it('rejects sparse row indices and oversized merge ranges before ExcelJS workbook loading', async () => {
    const sparse = new ExcelJS.Workbook();
    const sparseSheet = sparse.addWorksheet('sparse');
    sparseSheet.getCell('A10002').value = 'too far';
    await expect(parseSupplierFile('feed.xlsx', Buffer.from(await sparse.xlsx.writeBuffer())))
      .rejects.toThrow('INVALID_SYNC_RECORDS');

    const merged = new ExcelJS.Workbook();
    const mergedSheet = merged.addWorksheet('merged');
    mergedSheet.mergeCells('A1:B10002');
    await expect(parseSupplierFile('feed.xlsx', Buffer.from(await merged.xlsx.writeBuffer())))
      .rejects.toThrow('INVALID_SYNC_RECORDS');
  });
});
