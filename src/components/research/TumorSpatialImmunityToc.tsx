import ResearchDeepDiveToc, { type DeepDiveTocItem } from './ResearchDeepDiveToc';

export const tumorSpatialImmunityChapters = {
  locations: {
    id: 'spatial-locations',
    number: '01',
    label: '不同部位的免疫状态',
    description: '六类常见组织区域',
  },
  themes: {
    id: 'cross-cancer-themes',
    number: '02',
    label: '跨癌症比较',
    description: '共同点与癌症间差异',
  },
  methods: {
    id: 'evidence-route',
    number: '03',
    label: '研究技术',
    description: '原理、流程、质控与解释范围',
  },
  references: {
    id: 'references',
    number: '04',
    label: '参考文献',
    description: '页面引用的代表性论文',
  },
} satisfies Record<string, DeepDiveTocItem>;

const items = Object.values(tumorSpatialImmunityChapters);

export default function TumorSpatialImmunityToc() {
  return <ResearchDeepDiveToc items={items} showMobileBackToTop />;
}
