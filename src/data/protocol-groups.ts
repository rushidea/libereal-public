export const PROTOCOL_GROUPS = [
  { id: 'molecular', label: '分子与基因', categories: ['分子生物学'] },
  { id: 'protein-immune', label: '蛋白与免疫', categories: ['蛋白检测', '免疫检测', '蛋白研究', '放射免疫'] },
  { id: 'cell-imaging', label: '细胞与成像', categories: ['细胞培养', '细胞成像', '细胞结构与功能'] },
  { id: 'single-cell-flow', label: '单细胞与分选', categories: ['细胞分析', '单细胞分析', '磁珠分选', '细胞分离'] },
] as const;

export type ProtocolGroup = (typeof PROTOCOL_GROUPS)[number];
export type ProtocolGroupId = ProtocolGroup['id'];

export function getProtocolGroupById(id: string | null): ProtocolGroup | null {
  if (!id) return null;
  return PROTOCOL_GROUPS.find((group) => group.id === id) ?? null;
}
