import ExcelJS from 'exceljs';

export const PRICING_ADJUSTMENT_TEMPLATE_FILE_NAME = '商品集中调价导入模板.xlsx';

export const PRICING_ADJUSTMENT_TEMPLATE_HEADERS = [
  '品牌', '商品名', '货号', '主规格', '原价', '售价', '成本价', '最低限价',
];

export async function buildPricingAdjustmentTemplate(canEditCostPrice = true): Promise<{ fileName: string; buffer: Buffer }> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('调价货号');
  const headers = canEditCostPrice
    ? PRICING_ADJUSTMENT_TEMPLATE_HEADERS
    : PRICING_ADJUSTMENT_TEMPLATE_HEADERS.filter((header) => header !== '成本价');
  sheet.addRow(headers);
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const specColumn = headers.indexOf('主规格') + 1;
  const costColumn = headers.indexOf('成本价') + 1;
  if (specColumn > 0) sheet.getCell(1, specColumn).note = '可选：填写变体/包装规格；留空表示主规格。';
  if (costColumn > 0) sheet.getCell(1, costColumn).note = '可选：仅有成本价权限的管理员填写。';
  sheet.columns = headers.map((header) => ({
    width: header === '商品名' ? 28 : header === '货号' ? 18 : header === '品牌' ? 16 : header === '主规格' ? 16 : 14,
  }));
  sheet.getColumn(headers.indexOf('货号') + 1).numFmt = '@';
  return {
    fileName: PRICING_ADJUSTMENT_TEMPLATE_FILE_NAME,
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
  };
}

export async function readPricingAdjustmentTemplate(canEditCostPrice = true): Promise<{ fileName: string; buffer: Buffer }> {
  return buildPricingAdjustmentTemplate(canEditCostPrice);
}
