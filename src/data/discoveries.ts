export type DiscoveryJournalRegion = 'jiangsu' | 'zhejiang' | 'shanghai' | 'anhui';
export type DiscoveryJournalCity = '南京' | '无锡' | '苏州' | '合肥' | '杭州' | '温州' | '上海';

export type DiscoveryJournalId =
  | 'jbr'
  | 'cjnm'
  | 'kd'
  | 'er'
  | 'sm'
  | 'bdr'
  | 'smab'
  | 'rmp'
  | 'cmi'
  | 'inm'
  | 'cme'
  | 'jzusb'
  | 'bdm'
  | 'eav'
  | 'wjp'
  | 'phenomics'
  | 'lifemet'
  | 'tn'
  | 'medx'
  | 'jim';

export type ImpactFactorPoint = {
  year: 2023 | 2024 | 2025;
  value: number | null;
};

export type DiscoveryJournal = {
  id: DiscoveryJournalId;
  shortName: string;
  name: string;
  nameZh: string;
  institution: string;
  city: DiscoveryJournalCity;
  region: DiscoveryJournalRegion;
  issn: string;
  editorInChief: string;
  impactFactorHistory: ReadonlyArray<ImpactFactorPoint>;
  impactFactorNote?: string;
  focus: string;
  description: string;
  homepageUrl: string;
  coverUrl?: string;
  coverFallbackUrl?: string;
  coverFit?: 'cover' | 'contain';
};

export type DiscoveryItem = {
  id: string;
  journalId: DiscoveryJournalId;
  journal: string;
  institution: string;
  city: DiscoveryJournalCity;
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

export const DISCOVERY_REGIONS = [
  { id: 'jiangsu', label: '江苏高校', shortLabel: '江苏' },
  { id: 'zhejiang', label: '浙江高校', shortLabel: '浙江' },
  { id: 'shanghai', label: '上海高校', shortLabel: '上海' },
  { id: 'anhui', label: '安徽高校', shortLabel: '安徽' },
] as const satisfies ReadonlyArray<{
  id: DiscoveryJournalRegion;
  label: string;
  shortLabel: string;
}>;

export const DISCOVERY_JOURNALS = [
  {
    id: 'jbr',
    shortName: 'JBR',
    name: 'Journal of Biomedical Research',
    nameZh: '生物医学研究杂志',
    institution: '南京医科大学',
    city: '南京',
    region: 'jiangsu',
    issn: '1674-8301',
    editorInChief: '胡志斌（执行主编：魏庆义）',
    impactFactorHistory: [
      { year: 2023, value: 2.0 },
      { year: 2024, value: 2.4 },
      { year: 2025, value: 3.7 },
    ],
    focus: '基础医学、临床医学、转化医学与公共卫生',
    description: '前身为《南京医科大学学报（英文版）》，由南京医科大学主办，刊发基础医学、临床医学、转化医学及公共卫生领域的原创研究与综述。',
    homepageUrl: 'https://www.jbr-pub.org.cn/',
    coverUrl: '/api/discoveries/cover/jbr',
    coverFit: 'cover',
  },
  {
    id: 'cjnm',
    shortName: 'CJNM',
    name: 'Chinese Journal of Natural Medicines',
    nameZh: '中国天然药物（英文）',
    institution: '中国药科大学、中国药学会',
    city: '南京',
    region: 'jiangsu',
    issn: '2095-6975',
    editorInChief: '孔令义',
    impactFactorHistory: [
      { year: 2023, value: 4.1 },
      { year: 2024, value: 4.7 },
      { year: 2025, value: 7.5 },
    ],
    focus: '天然药物化学、药理、药剂与药物资源',
    description: '由教育部主管、中国药科大学与中国药学会联合主办，聚焦天然药物化学、药理、药剂及药物资源研究，被 SCI 与 PubMed/MEDLINE 收录，入选中国科技期刊卓越行动计划。',
    homepageUrl: 'https://www.cjnmcpu.com/',
    coverUrl: 'https://ars.els-cdn.com/content/image/X18755364.jpg',
    coverFit: 'cover',
  },
  {
    id: 'kd',
    shortName: 'KD',
    name: 'Kidney Diseases',
    nameZh: '肾脏疾病',
    institution: '南京大学医学院附属金陵医院等',
    city: '南京',
    region: 'jiangsu',
    issn: '2296-9381',
    editorInChief: '余学清（顾问主编：刘志红）',
    impactFactorHistory: [
      { year: 2023, value: 3.2 },
      { year: 2024, value: 3.1 },
      { year: 2025, value: 3.7 },
    ],
    focus: '肾脏病学基础机制与临床研究',
    description: '由南京大学医学院附属金陵医院（国家肾脏疾病临床医学研究中心）等参与主办、S. Karger AG / Oxford Academic 出版，专注肾脏病学基础研究与临床转化进展。',
    homepageUrl: 'https://karger.com/kdd/issue/12/1',
    coverUrl: 'https://karger.silverchair-cdn.com/karger/content_public/journal/kdd/issue/12/1/59/m_285313_cover.png?Expires=1801365983&Signature=YFgc16WgKzoFVAzrStWspsJO2KK92tT61kjR4z4YAcgiXIleW84rdMZXb6ShFw02C2Eja04dXFhWUBc3jasabEFWdLTHHAbHLSrt1C3Dn6VSjRd~UQUEuUry2g8uMivJhEbKYn3DPXAq4Ti6qODDWV2OX4GWwRGoa2MTnfOaKtmuis-GkMge1eft6hpA4NxE0jeq3EZwqfh4qzshi46VhwWrIa9HvTfz46i0OkL0ah2ZbvHlnHgKxm10vhCDoOiocXgaQinzgXNnki4QtV7Qh44W3Tfb0H0XBGRDmOQO49DB-RN6pS0z0y6lrc-a~b4LO-c7IA~oXqI5CbrURDNsJA__&Key-Pair-Id=APKAIE5G5CRDK6RD3PGA',
    coverFallbackUrl: 'https://academic.oup.com/data/sitebuilderassetsoriginals/live/images/kdd/kdd_ogimage.png',
    coverFit: 'cover',
  },
  {
    id: 'er',
    shortName: 'ER',
    name: 'Engineered Regeneration',
    nameZh: '工程再生',
    institution: '东南大学 / 南京鼓楼医院团队',
    city: '南京',
    region: 'jiangsu',
    issn: '2666-1381',
    editorInChief: '赵远锦、边黎明、朱东晖',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: null },
      { year: 2025, value: null },
    ],
    impactFactorNote: 'Scopus Q1（暂未纳入 JCR IF 序列）',
    focus: '生物医用材料、组织工程与再生医学',
    description: '由东南大学/南京鼓楼医院赵远锦教授担任主编，聚焦生物医用材料、组织工程、再生医学及仿生器件等医工交叉研究。',
    homepageUrl: 'https://www.sciencedirect.com/journal/engineered-regeneration',
    coverUrl: 'https://ars.els-cdn.com/content/image/X26661381.jpg',
    coverFit: 'cover',
  },
  {
    id: 'sm',
    shortName: 'SM',
    name: 'Smart Medicine',
    nameZh: '智能医学',
    institution: '东南大学 / 南京鼓楼医院团队',
    city: '南京',
    region: 'jiangsu',
    issn: '2751-1871',
    editorInChief: 'Yihai Cao（曹义海）、David A. Weitz',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: 11.6 },
      { year: 2025, value: 12.8 },
    ],
    focus: '智能生物材料、微流控、生物传感与精准医疗',
    description: '由 Wiley 出版，与东南大学/南京鼓楼医院等团队深度协同，聚焦智能生物材料、微流控技术、生物传感及医工交叉精准医疗研究。',
    homepageUrl: 'https://onlinelibrary.wiley.com/journal/27511871',
    coverUrl: 'https://media.wiley.com/journal/27511871-cover.jpg',
    coverFit: 'cover',
  },
  {
    id: 'bdr',
    shortName: 'BDR',
    name: 'BioDesign Research',
    nameZh: '生物设计研究',
    institution: '南京农业大学',
    city: '南京',
    region: 'jiangsu',
    issn: '2693-1257',
    editorInChief: 'Xiaohan Yang、Alfonso Jaramillo（执行主编：程宗明）',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: 4.7 },
      { year: 2025, value: 7.2 },
    ],
    focus: '合成生物学、基因编辑与生物系统设计',
    description: '依托南京农业大学主办，核心聚焦合成生物学、基因编辑、生物系统设计与工程细胞等生物医药上游关键技术。',
    homepageUrl: 'https://www.sciencedirect.com/journal/biodesign-research',
    coverUrl: 'https://ars.els-cdn.com/content/image/X26931257.jpg',
    coverFit: 'cover',
  },
  {
    id: 'smab',
    shortName: 'SMAB',
    name: 'Systems Microbiology and Biomanufacturing',
    nameZh: '系统微生物学与生物制造（英文）',
    institution: '江南大学',
    city: '无锡',
    region: 'jiangsu',
    issn: '2662-7663',
    editorInChief: '徐岩、Ashok Pandey（执行主编：刘龙）',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: 2.9 },
      { year: 2025, value: 3.5 },
    ],
    focus: '系统微生物学、合成生物学、代谢工程与绿色生物制造',
    description: '由江南大学主办并与 Springer Nature 合作出版的国际英文期刊，聚焦系统微生物学、合成生物学、代谢工程及其在生物医药与生命科学领域的生物制造应用。',
    homepageUrl: 'https://link.springer.com/journal/43393',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/43393?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'rmp',
    shortName: 'RMP',
    name: 'Radiation Medicine and Protection',
    nameZh: '辐射医学与防护（英文）',
    institution: '苏州大学、中华医学会',
    city: '苏州',
    region: 'jiangsu',
    issn: '2666-5557',
    editorInChief: '周光明',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: null },
      { year: 2025, value: null },
    ],
    impactFactorNote: 'ESCI / Scopus 收录（暂未出 JCR IF）',
    focus: '放射生物学、辐射肿瘤治疗、核医学与放射防护',
    description: '由苏州大学与中国疾病预防控制中心辐射防护与核安全医学所等共建、Elsevier 合作出版的英文期刊，聚焦放射生物学、肿瘤放疗机制与辐射医学防护。',
    homepageUrl: 'https://www.sciencedirect.com/journal/radiation-medicine-and-protection',
    coverUrl: 'https://ars.els-cdn.com/content/image/X26665557.jpg',
    coverFit: 'cover',
  },
  {
    id: 'cmi',
    shortName: 'CMI',
    name: 'Cellular & Molecular Immunology',
    nameZh: '细胞与分子免疫学',
    institution: '中国科学技术大学、中国免疫学会',
    city: '合肥',
    region: 'anhui',
    issn: '2042-0226',
    editorInChief: '曹雪涛、田志刚',
    impactFactorHistory: [
      { year: 2023, value: 11.7 },
      { year: 2024, value: 19.8 },
      { year: 2025, value: 23.9 },
    ],
    focus: '基础免疫学与临床免疫学前沿',
    description: '由中国免疫学会与中国科学技术大学共同主办、中科大承办并与 Springer Nature 合作出版，免疫学领域高影响力 SCI 期刊，聚焦基础与临床免疫学前沿进展。',
    homepageUrl: 'https://www.nature.com/cmi/',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/41423?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'inm',
    shortName: 'iNew Med',
    name: 'iNew Medicine',
    nameZh: '智新医学',
    institution: '安徽医科大学',
    city: '合肥',
    region: 'anhui',
    issn: '3067-2767',
    editorInChief: '翁建平、陈育庆（Y. Eugene Chen）',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: null },
      { year: 2025, value: null },
    ],
    impactFactorNote: '2025 年创刊新刊（已入选 DOAJ，暂未出 JCR IF）',
    focus: '生物医学综合、临床转化与精准医疗',
    description: '创刊于 2025 年 7 月，由安徽医科大学主办并与 Wiley 合作出版的生物医学综合性开放获取英文期刊，已入选 DOAJ 数据库。',
    homepageUrl: 'https://onlinelibrary.wiley.com/journal/30672767',
    coverUrl: 'https://media.wiley.com/journal/30672767-cover.jpg',
    coverFit: 'cover',
  },
  {
    id: 'cme',
    shortName: 'CME',
    name: 'Clinical and Molecular Epidemiology',
    nameZh: '临床与分子流行病学',
    institution: '安徽医科大学公共卫生学院等',
    city: '合肥',
    region: 'anhui',
    issn: '3005-7086',
    editorInChief: '毛琛',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: null },
      { year: 2025, value: null },
    ],
    impactFactorNote: '新锐期刊（暂未出 JCR IF）',
    focus: '临床流行病学、分子流行病学与公共卫生',
    description: '由安徽医科大学公共卫生学院等参与共建的英文期刊，聚焦临床与分子流行病学、疾病风险机制及公共卫生交叉研究。',
    homepageUrl: 'https://www.innovationforever.com/Journals/CME',
    coverUrl: 'https://image.innovationforever.com/file/20240520/c52af2d606bc433ca60b43afaa2eaa88/CME-C.jpg',
    coverFit: 'cover',
  },
  {
    id: 'jzusb',
    shortName: 'JZUS-B',
    name: 'Journal of Zhejiang University-SCIENCE B',
    nameZh: '浙江大学学报（英文版）B辑',
    institution: '浙江大学',
    city: '杭州',
    region: 'zhejiang',
    issn: '1862-1783',
    editorInChief: '段树民、巴德年',
    impactFactorHistory: [
      { year: 2023, value: 4.3 },
      { year: 2024, value: 4.9 },
      { year: 2025, value: 5.7 },
    ],
    focus: '生物医学、生物化学、分子与细胞生物学及生物技术',
    description: '由浙江大学主办并与 Springer Nature 合作出版的综合性生物医学英文 SCI 期刊，覆盖基础医学、临床转化、神经科学与生命科学前沿。',
    homepageUrl: 'https://link.springer.com/journal/11585',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/11585?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'bdm',
    shortName: 'BDM',
    name: 'Bio-Design and Manufacturing',
    nameZh: '生物设计与制造（英文）',
    institution: '浙江大学',
    city: '杭州',
    region: 'zhejiang',
    issn: '2522-8552',
    editorInChief: '杨华勇、崔占峰',
    impactFactorHistory: [
      { year: 2023, value: 7.6 },
      { year: 2024, value: 7.6 },
      { year: 2025, value: 8.0 },
    ],
    focus: '生物制造、生物 3D 打印、生物材料与类器官工程',
    description: '由浙江大学主办、Springer Nature 合作出版的医工交叉 JCR Q1 期刊，聚焦生物制造、生物 3D 打印、仿生器件与再生医学工程。',
    homepageUrl: 'https://link.springer.com/journal/42242',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/42242?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'eav',
    shortName: 'E&V',
    name: 'Eye and Vision',
    nameZh: '眼与视觉（英文）',
    institution: '温州医科大学',
    city: '温州',
    region: 'zhejiang',
    issn: '2326-0254',
    editorInChief: '瞿佳',
    impactFactorHistory: [
      { year: 2023, value: 4.1 },
      { year: 2024, value: 4.2 },
      { year: 2025, value: 5.2 },
    ],
    focus: '眼科学、视光学与视觉神经科学',
    description: '由温州医科大学主办、BMC / Springer Nature 合作出版的国际开放获取 SCI Q1 期刊，聚焦眼科学基础机制、视光学与临床视觉科学。',
    homepageUrl: 'https://eandv.biomedcentral.com/',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/40662?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'wjp',
    shortName: 'WJP',
    name: 'World Journal of Pediatrics',
    nameZh: '世界儿科杂志（英文）',
    institution: '浙江大学医学院附属儿童医院',
    city: '杭州',
    region: 'zhejiang',
    issn: '1867-0687',
    editorInChief: '赵正言、舒强',
    impactFactorHistory: [
      { year: 2023, value: 3.6 },
      { year: 2024, value: 4.5 },
      { year: 2025, value: 7.3 },
    ],
    focus: '儿科学、发育遗传学与儿童临床转化医学',
    description: '由浙江大学医学院附属儿童医院主办、Springer Nature 合作出版的儿科学 SCI Q1 期刊，覆盖儿童遗传代谢、免疫与发育临床研究。',
    homepageUrl: 'https://link.springer.com/journal/12519',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/12519?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'phenomics',
    shortName: 'Phenomics',
    name: 'Phenomics',
    nameZh: '表型组学（英文）',
    institution: '复旦大学、上海国际人类表型组研究院',
    city: '上海',
    region: 'shanghai',
    issn: '2730-5848',
    editorInChief: '金力',
    impactFactorHistory: [
      { year: 2023, value: 5.5 },
      { year: 2024, value: 6.4 },
      { year: 2025, value: 5.5 },
    ],
    focus: '人类表型组学、多组学队列与精准医学',
    description: '由复旦大学与上海国际人类表型组研究院联合创办、Springer Nature 出版的 JCR Q1 期刊，聚焦表型组测量、多组学整合与人群精准队列研究。',
    homepageUrl: 'https://link.springer.com/journal/43657',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/43657?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'lifemet',
    shortName: 'Life Metab',
    name: 'Life Metabolism',
    nameZh: '生命代谢（英文）',
    institution: '复旦大学代谢与整合生物学研究院、高等教育出版社',
    city: '上海',
    region: 'shanghai',
    issn: '2755-0230',
    editorInChief: '李蓬、John R. Speakman',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: null },
      { year: 2025, value: 6.3 },
    ],
    focus: '细胞与器官代谢、代谢性疾病与能量稳态',
    description: '依托复旦大学代谢与整合生物学研究院，与高等教育出版社及牛津大学出版社合作出版的开放获取期刊，专注代谢生物学与代谢性疾病前沿机制。',
    homepageUrl: 'https://academic.oup.com/lifemeta',
    coverUrl: 'https://oup.silverchair-cdn.com/oup/backfile/Content_public/Journal/lifemeta/Issue/5/6/9/m_cover.jpeg?Expires=1801366340&Signature=o6L0FgIE5xkUhKbAOS~NReEzs09PNE7DzQZFhDoQGm2N6DvoRQnEPXk14B670y1Cx0ShWDHrabewFwqbhJp9LJLoVpeWATCPLHB2A-6s3Pe3ZUApvVR4~eB35sWbFsNuIvc490IwxriGcm8K~4Z8BvbcanODwR0XPwzbYTzyNhVWz2A4SJP7XOIvEVCVv36tLDBxQTpbxuF3BVYgEerHlJGs5v3kvMoPNH0DWxmrt02MsXToO1rpHNWMBcEQKDWRXiOXOAYnR3AyYDDIzstjsE35BXcE-L18gx8EAc6EwFDogHeASuDYxW1~PQApHvGO1xsOYnBGrt5mt7-GDCYI3w__&Key-Pair-Id=APKAIE5G5CRDK6RD3PGA',
    coverFallbackUrl: 'https://academic.oup.com/data/sitebuilderassetsoriginals/live/images/lifemeta/lifemeta_ogimage.png',
    coverFit: 'cover',
  },
  {
    id: 'tn',
    shortName: 'TN',
    name: 'Translational Neurodegeneration',
    nameZh: '转化神经变性病（英文）',
    institution: '上海交通大学医学院附属瑞金医院',
    city: '上海',
    region: 'shanghai',
    issn: '2047-9158',
    editorInChief: '陈生弟',
    impactFactorHistory: [
      { year: 2023, value: 9.6 },
      { year: 2024, value: 13.4 },
      { year: 2025, value: 19.1 },
    ],
    focus: '神经退行性疾病机制、生物标志物与转化治疗',
    description: '由上海交通大学医学院附属瑞金医院主办、BMC / Springer Nature 合作出版的神经科学顶级 SCI Q1 期刊，聚焦阿尔茨海默病、帕金森病等转化研究。',
    homepageUrl: 'https://translationalneurodegeneration.biomedcentral.com/',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/40035?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'medx',
    shortName: 'Med-X',
    name: 'Med-X',
    nameZh: '生医工交叉与探索（英文）',
    institution: '上海交通大学',
    city: '上海',
    region: 'shanghai',
    issn: '2731-9377',
    editorInChief: '徐学敏、李松（Song Li）',
    impactFactorHistory: [
      { year: 2023, value: null },
      { year: 2024, value: null },
      { year: 2025, value: null },
    ],
    impactFactorNote: '2023 年创刊（Scopus CiteScore 7.5，暂未出 JCR IF）',
    focus: '生物医学工程、智能传感、细胞工程与医疗器械',
    description: '由上海交通大学与 Springer Nature 合作创办的开放获取英文期刊，聚焦生物医学工程、生物电子传感、微纳诊疗与医工交叉前沿探索。',
    homepageUrl: 'https://link.springer.com/journal/44258',
    coverUrl: 'https://media.springernature.com/w316/springer-static/cover-hires/journal/44258?as=webp',
    coverFit: 'cover',
  },
  {
    id: 'jim',
    shortName: 'JIM',
    name: 'Journal of Integrative Medicine',
    nameZh: '结合医学学报（英文）',
    institution: '上海中医药大学、中国中西医结合学会',
    city: '上海',
    region: 'shanghai',
    issn: '2095-4964',
    editorInChief: '季光、凌昌全',
    impactFactorHistory: [
      { year: 2023, value: 4.3 },
      { year: 2024, value: 4.2 },
      { year: 2025, value: 5.2 },
    ],
    focus: '中西医结合临床循证、天然产物药理与转化医学',
    description: '由上海中医药大学与中国中西医结合学会主办、Elsevier 合作出版的 SCI 期刊，聚焦中西医结合机制研究、临床循证与代谢肿瘤转化医学。',
    homepageUrl: 'https://www.sciencedirect.com/journal/journal-of-integrative-medicine',
    coverUrl: 'https://ars.els-cdn.com/content/image/X20954964.jpg',
    coverFit: 'cover',
  },
] as const satisfies ReadonlyArray<DiscoveryJournal>;

export const DISCOVERY_PAGE_SIZE = 160;
