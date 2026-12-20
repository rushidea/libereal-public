export type ScenesNavLink = {
  slug: string;
  label: string;
};

export type ScenesNavGroup = {
  id: string;
  title: string;
  tabLabel: string;
  links: ScenesNavLink[];
};

export const scenesNavGroups: ScenesNavGroup[] = [
  {
    id: 'protein-immuno',
    title: '蛋白与免疫检测',
    tabLabel: '蛋白免疫',
    links: [
      { slug: 'western-blot', label: 'Western Blot' },
      { slug: 'elisa', label: 'ELISA' },
      { slug: 'elispot-fluorospot', label: 'ELISpot / FluoroSpot' },
      { slug: 'ihc', label: 'IHC / 免疫组化' },
      { slug: 'immunofluorescence', label: '免疫荧光' },
      { slug: 'protein-biophysics-tpd', label: '蛋白互作与靶向降解' },
    ],
  },
  {
    id: 'cell-analysis',
    title: '细胞分析与代谢',
    tabLabel: '细胞与代谢',
    links: [
      { slug: 'magnetic-cell-separation', label: '免疫磁珠分选 / 细胞分离' },
      { slug: 'flow-cytometry', label: '流式细胞术' },
      { slug: 'single-cell-omics', label: '单细胞组学' },
      { slug: 'extracellular-vesicles', label: '细胞外囊泡研究' },
      { slug: 'cell-metabolism-death', label: '细胞代谢与死亡机制' },
    ],
  },
  {
    id: 'spatial-imaging',
    title: '空间与体内成像',
    tabLabel: '空间与体内',
    links: [
      { slug: 'spatial-biology', label: '空间生物学' },
      { slug: 'small-animal-imaging', label: '啮齿类体内实验与活体成像' },
    ],
  },
  {
    id: 'models-culture',
    title: '类器官与模式生物',
    tabLabel: '类器官与神经',
    links: [
      { slug: 'organoid-3d-culture', label: '类器官与 3D 细胞培养' },
      { slug: 'neuroscience-model-organisms', label: '神经科学与模式生物' },
    ],
  },
  {
    id: 'gene-omics',
    title: '基因编辑、递送与组学',
    tabLabel: '编辑与递送',
    links: [
      { slug: 'crispr-gene-editing', label: 'CRISPR 基因编辑' },
      { slug: 'viral-delivery-lnp', label: '病毒包装与核酸递送' },
      { slug: 'proteomics-mass-spec', label: '蛋白组学与质谱分析' },
    ],
  },
  {
    id: 'molecular',
    title: '分子生物学',
    tabLabel: '分子生物学',
    links: [
      { slug: 'molecular-biology', label: '分子生物学' },
    ],
  },
  {
    id: 'plant-biology',
    title: '植物生物学',
    tabLabel: '植物生物学',
    links: [
      { slug: 'plant-biology', label: '植物分子与生理实验' },
    ],
  },
];
