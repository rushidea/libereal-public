export type DiscoveryJournalId =
  | 'jbr'
  | 'cjnm'
  | 'kd'
  | 'er'
  | 'sm'
  | 'bdr'
  | 'cmi'
  | 'inm'
  | 'cme';

export type DiscoveryJournal = {
  id: DiscoveryJournalId;
  shortName: string;
  name: string;
  nameZh: string;
  institution: string;
  city: '南京' | '合肥';
  region: 'nanjing' | 'anhui';
  focus: string;
  description: string;
  homepageUrl: string;
};

export type DiscoveryItem = {
  id: string;
  journalId: DiscoveryJournalId;
  journal: string;
  institution: string;
  city: '南京' | '合肥';
  title: string;
  titleEn?: string;
  summary?: string;
  authors: string[];
  articleType: string;
  publishedAt: string;
  doi?: string;
  url: string;
  volume?: string;
  issue?: string;
  pages?: string;
};

export type DiscoveryCacheData = {
  discoveries: DiscoveryItem[];
  updatedAt: string;
  sources: Record<DiscoveryJournalId, { fetched: number; available: boolean }>;
};

export const DISCOVERY_JOURNALS = [
  {
    id: 'jbr',
    shortName: 'JBR',
    name: 'Journal of Biomedical Research',
    nameZh: '生物医学研究杂志',
    institution: '南京医科大学',
    city: '南京',
    region: 'nanjing',
    focus: '基础医学、临床医学、转化医学与公共卫生',
    description: '前身为《南京医科大学学报（英文版）》，由南京医科大学主办，刊发基础医学、临床医学、转化医学及公共卫生领域的原创研究与综述。',
    homepageUrl: 'https://www.jbr-pub.org.cn/',
  },
  {
    id: 'cjnm',
    shortName: 'CJNM',
    name: 'Chinese Journal of Natural Medicines',
    nameZh: '中国天然药物（英文）',
    institution: '中国药科大学、中国药学会',
    city: '南京',
    region: 'nanjing',
    focus: '天然药物化学、药理、药剂与药物资源',
    description: '由教育部主管、中国药科大学与中国药学会联合主办，聚焦天然药物化学、药理、药剂及药物资源研究，被 SCI 与 PubMed/MEDLINE 收录，入选中国科技期刊卓越行动计划。',
    homepageUrl: 'https://www.cjnmcpu.com/',
  },
  {
    id: 'kd',
    shortName: 'KD',
    name: 'Kidney Diseases',
    nameZh: '肾脏疾病',
    institution: '南京大学医学院附属金陵医院等',
    city: '南京',
    region: 'nanjing',
    focus: '肾脏病学基础机制与临床研究',
    description: '由南京大学医学院附属金陵医院（国家肾脏疾病临床医学研究中心）等参与主办、S. Karger AG 出版，专注肾脏病学基础研究与临床转化进展。',
    homepageUrl: 'https://karger.com/kdd',
  },
  {
    id: 'er',
    shortName: 'ER',
    name: 'Engineered Regeneration',
    nameZh: '工程再生',
    institution: '东南大学 / 南京鼓楼医院团队',
    city: '南京',
    region: 'nanjing',
    focus: '生物医用材料、组织工程与再生医学',
    description: '由东南大学/南京鼓楼医院赵远锦教授担任主编，聚焦生物医用材料、组织工程、再生医学及仿生器件等医工交叉研究。',
    homepageUrl: 'https://www.sciencedirect.com/journal/engineered-regeneration',
  },
  {
    id: 'sm',
    shortName: 'SM',
    name: 'Smart Medicine',
    nameZh: '智能医学',
    institution: '东南大学 / 南京鼓楼医院团队',
    city: '南京',
    region: 'nanjing',
    focus: '智能生物材料、微流控、生物传感与精准医疗',
    description: '由东南大学/南京鼓楼医院赵远锦教授担任主编、Wiley 出版，聚焦智能生物材料、微流控技术、生物传感及医工交叉精准医疗研究。',
    homepageUrl: 'https://onlinelibrary.wiley.com/journal/27511871',
  },
  {
    id: 'bdr',
    shortName: 'BDR',
    name: 'BioDesign Research',
    nameZh: '生物设计研究',
    institution: '南京农业大学',
    city: '南京',
    region: 'nanjing',
    focus: '合成生物学、基因编辑与生物系统设计',
    description: '依托南京农业大学主办，核心聚焦合成生物学、基因编辑、生物系统设计与工程细胞等生物医药上游关键技术。',
    homepageUrl: 'https://www.sciencedirect.com/journal/biodesign-research',
  },
  {
    id: 'cmi',
    shortName: 'CMI',
    name: 'Cellular & Molecular Immunology',
    nameZh: '细胞与分子免疫学',
    institution: '中国科学技术大学、中国免疫学会',
    city: '合肥',
    region: 'anhui',
    focus: '基础免疫学与临床免疫学前沿',
    description: '由中国免疫学会与中国科学技术大学共同主办、中科大承办并与 Springer Nature 合作出版，免疫学领域高影响力 SCI 期刊，聚焦基础与临床免疫学前沿进展。',
    homepageUrl: 'https://www.nature.com/cmi/',
  },
  {
    id: 'inm',
    shortName: 'iNew Med',
    name: 'iNew Medicine',
    nameZh: '智新医学',
    institution: '安徽医科大学',
    city: '合肥',
    region: 'anhui',
    focus: '生物医学综合、临床转化与精准医疗',
    description: '创刊于 2025 年 7 月，由安徽医科大学主办并与 Wiley 合作出版的生物医学综合性开放获取英文期刊，已入选 DOAJ 数据库。',
    homepageUrl: 'https://onlinelibrary.wiley.com/journal/30672767',
  },
  {
    id: 'cme',
    shortName: 'CME',
    name: 'Clinical and Molecular Epidemiology',
    nameZh: '临床与分子流行病学',
    institution: '安徽医科大学公共卫生学院等',
    city: '合肥',
    region: 'anhui',
    focus: '临床流行病学、分子流行病学与公共卫生',
    description: '由安徽医科大学公共卫生学院共同主办的英文期刊，聚焦临床与分子流行病学、疾病风险机制及公共卫生交叉研究。',
    homepageUrl: 'https://www.innovationforever.com/cme',
  },
] as const satisfies ReadonlyArray<DiscoveryJournal>;

export const DISCOVERY_PAGE_SIZE = 72;
