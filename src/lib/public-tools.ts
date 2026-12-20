import { scenes, type SceneResource } from '@/data/scenes';

export type ToolGroupId =
  | 'antibody-immune'
  | 'cell-flow'
  | 'imaging-spatial'
  | 'sequence-editing'
  | 'structure-ai'
  | 'proteomics-data'
  | 'research-utilities';

export type ToolLayoutGroup = {
  id: ToolGroupId;
  title: string;
  shortLabel: string;
  categories: readonly string[];
};

export type PublicToolItem = SceneResource & {
  category: string;
  sceneTitle: string;
  groupId: ToolGroupId | 'other';
  groupTitle: string;
  groupShortLabel: string;
};

export type GroupedPublicTools = {
  id: ToolGroupId | 'other';
  title: string;
  shortLabel: string;
  items: PublicToolItem[];
};

export const TOOL_LAYOUT_GROUPS: readonly ToolLayoutGroup[] = [
  {
    id: 'antibody-immune',
    title: '抗体验证与免疫资源',
    shortLabel: '抗体免疫',
    categories: [
      '抗体验证与选型',
      '蛋白表达与抗体验证',
      '抗原和表位资源',
      '免疫数据资源',
      '细胞 marker 参考',
    ],
  },
  {
    id: 'cell-flow',
    title: '细胞图谱与流式分析',
    shortLabel: '细胞流式',
    categories: [
      '公共细胞图谱',
      '单细胞分析',
      '细胞注释',
      '细胞通讯与轨迹',
      'FCS 数据分析',
      '流式数据参考',
      '流式数据资源',
    ],
  },
  {
    id: 'imaging-spatial',
    title: '图像与空间分析',
    shortLabel: '图像空间',
    categories: [
      '图像与 ROI',
      '图像分析',
      '图像定量',
      '图像数据',
      '图像数据管理',
      '图像查看',
      '组织图像',
      '组织图像分析',
      '通用图像分析',
      '三维影像',
      '细胞图像分析',
      '细胞与核分割',
      'AI 模型库',
      '类器官分析',
      '空间组学分析',
      '脑图谱',
      '行为学分析',
      '表型定量',
    ],
  },
  {
    id: 'sequence-editing',
    title: '序列、测序与基因编辑',
    shortLabel: '序列编辑',
    categories: [
      '序列查询',
      '引物检查',
      '引物设计',
      '克隆构建',
      '基因组浏览与质控',
      '生信分析流程',
      'RNA 调控与靶标',
      '基因编辑',
      'sgRNA 设计',
      '脱靶评估',
      '编辑结果分析',
      '载体设计',
      '序列校验',
      'mRNA 设计',
      '植物数据库',
      '调控分析',
    ],
  },
  {
    id: 'structure-ai',
    title: '蛋白结构、设计与分子发现',
    shortLabel: '结构与 AI',
    categories: [
      '蛋白结构与相互作用',
      '三维结构可视化',
      '冷冻电镜数据与分析',
      '蛋白设计与工程',
      '化合物与生物活性数据',
      'AI 分子建模与化学信息学',
      '分子对接与虚拟筛选',
      '蛋白信息',
      '互作网络',
    ],
  },
  {
    id: 'proteomics-data',
    title: '蛋白质组、代谢组与 EV',
    shortLabel: '质谱组学',
    categories: [
      '蛋白数据库',
      '公共数据归档',
      '质谱数据分析',
      '代谢组与质谱分析',
      '靶向质谱验证',
      'EV 数据库',
      'EV 规范与记录',
      '死亡机制',
      '代谢分析',
      '通路数据库',
    ],
  },
  {
    id: 'research-utilities',
    title: '实验计算与科研效率',
    shortLabel: '科研效率',
    categories: [
      '实验参考',
      '条带定量',
      '站内计算器',
      '开源实验记录',
      '文献管理',
      '本站推荐工具',
      '中和效价',
      '电生理分析',
      '模式生物库',
    ],
  },
];

export const GLOBAL_PUBLIC_TOOLS: readonly (SceneResource & {
  category: string;
  sceneTitle: string;
})[] = [
  {
    label: 'eLabFTW',
    href: 'https://www.elabftw.net/',
    description: 'AGPL-3.0 开源网页端电子实验记录本（ELN）与实验室库存管理系统，支持时间戳与实验归档。',
    category: '开源实验记录',
    sceneTitle: '科研记录',
    licenseLabel: 'AGPL-3.0',
  },
  {
    label: 'Zotero',
    href: 'https://www.zotero.org/',
    description: 'AGPL-3.0 开源跨平台文献管理与引文协作软件，支持 PDF 抓取、批注笔记与 Word/LaTeX 排版引用。',
    category: '文献管理',
    sceneTitle: '文献管理',
    licenseLabel: 'AGPL-3.0',
  },
  {
    label: 'Mole',
    href: 'https://mole.fit/?atp=libereal',
    description: '原生 macOS 开源系统工具，集应用清理、深度卸载、系统优化与磁盘空间分析于一体。',
    category: '本站推荐工具',
    sceneTitle: '效率工具',
    iconUrl: '/images/tool-favicons/mole.fit.png',
    licenseLabel: 'MIT',
  },
];

const EXCLUDED_GLOBAL_CATEGORIES = new Set<string>(['项目支持']);

function resolveToolGroup(category: string): Pick<PublicToolItem, 'groupId' | 'groupTitle' | 'groupShortLabel'> {
  const matched = TOOL_LAYOUT_GROUPS.find((group) => group.categories.includes(category));
  if (!matched) {
    return { groupId: 'other', groupTitle: '其他公共资源', groupShortLabel: '其他' };
  }
  return {
    groupId: matched.id,
    groupTitle: matched.title,
    groupShortLabel: matched.shortLabel,
  };
}

/** Collect deduplicated public analysis tools across scenes and global entries. */
export function getUniquePublicTools(): PublicToolItem[] {
  const seen = new Set<string>();
  const collected: PublicToolItem[] = [];

  for (const scene of scenes) {
    for (const tool of scene.analysisSoftware ?? []) {
      const category = tool.category ?? '公共资源';
      if (EXCLUDED_GLOBAL_CATEGORIES.has(category)) continue;
      const key = `${tool.label}::${tool.href}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push({
        ...tool,
        category,
        sceneTitle: tool.contextLabel ?? scene.title,
        ...resolveToolGroup(category),
      });
    }
  }

  for (const tool of GLOBAL_PUBLIC_TOOLS) {
    const key = `${tool.label}::${tool.href}`;
    if (seen.has(key)) continue;
    seen.add(key);
    collected.push({
      ...tool,
      ...resolveToolGroup(tool.category),
    });
  }

  return collected;
}

/** Group unique public analysis tools in TOOL_LAYOUT_GROUPS order. */
export function groupPublicTools(tools: PublicToolItem[]): GroupedPublicTools[] {
  const groups: GroupedPublicTools[] = TOOL_LAYOUT_GROUPS.map((group) => ({
    id: group.id,
    title: group.title,
    shortLabel: group.shortLabel,
    items: tools.filter((tool) => tool.groupId === group.id),
  }));

  const otherItems = tools.filter((tool) => tool.groupId === 'other');
  if (otherItems.length > 0) {
    groups.push({
      id: 'other',
      title: '其他公共资源',
      shortLabel: '其他',
      items: otherItems,
    });
  }

  return groups.filter((group) => group.items.length > 0);
}
