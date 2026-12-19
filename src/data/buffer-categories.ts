export const BUFFER_CATEGORY_ORDER = [
  '细胞培养',
  '蛋白检测',
  '分子生物学',
  '细胞成像',
  '蛋白研究',
  '免疫检测',
  '细胞分离',
] as const;

export type BufferCategoryName = (typeof BUFFER_CATEGORY_ORDER)[number];
