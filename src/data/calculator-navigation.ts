export type CalculatorNavGroupId = 'solution' | 'molecular' | 'protein' | 'cell' | 'bench';

export type CalculatorNavItem = {
  type:
    | 'dilution'
    | 'serial-dilution'
    | 'centrifuge'
    | 'solution'
    | 'buffer'
    | 'mw'
    | 'unit'
    | 'nucleic-acid'
    | 'pcr-mastermix'
    | 'primer-tools'
    | 'ligation'
    | 'sds-page'
    | 'protein-calc'
    | 'antibody-dilution'
    | 'elisa'
    | 'cell-seeding'
    | 'animal-dosing'
    | 'antibiotics'
    | 'culture-vessels'
    | 'lab-timer';
  name: string;
  desc: string;
  href: string;
};

export type CalculatorNavGroup = {
  id: CalculatorNavGroupId;
  label: string;
  items: CalculatorNavItem[];
};

const calcItem = (
  type: CalculatorNavItem['type'],
  name: string,
  desc: string,
): CalculatorNavItem => ({
  type,
  name,
  desc,
  href: `/research-tools/calculators?calculator=${type}`,
});

export const CALCULATOR_NAV_GROUPS: readonly CalculatorNavGroup[] = [
  {
    id: 'solution',
    label: '溶液与离心',
    items: [
      calcItem('dilution', '溶液稀释', 'C₁V₁=C₂V₂'),
      calcItem('serial-dilution', '梯度稀释', '系列标准品规划'),
      calcItem('centrifuge', '离心换算', 'RPM ↔ ×g'),
      calcItem('solution', '溶液配制', '质量 → 摩尔'),
      calcItem('buffer', '缓冲液配制', '缓冲体系计算'),
      calcItem('mw', '分子量计算', '化学式 → MW'),
      calcItem('unit', '单位换算', 'mM/mL 等浓度'),
    ],
  },
  {
    id: 'molecular',
    label: '分子与核酸',
    items: [
      calcItem('nucleic-acid', '核酸/拷贝数', 'ng/μL ↔ nM'),
      calcItem('pcr-mastermix', 'PCR Mix', '体系富余配制'),
      calcItem('primer-tools', '引物分析', 'Tm/GC/反向互补'),
      calcItem('ligation', '连接比例', 'Ligation/Gibson'),
    ],
  },
  {
    id: 'protein',
    label: '蛋白与免疫',
    items: [
      calcItem('sds-page', 'SDS-PAGE 配胶', '6%–15% 配方'),
      calcItem('protein-calc', '蛋白换算/pI', 'mg/mL↔μM/A280'),
      calcItem('antibody-dilution', '抗体稀释分装', '1:X / μg/mL'),
      calcItem('elisa', 'ELISA 拟合', '4PL 曲线回算'),
    ],
  },
  {
    id: 'cell',
    label: '细胞与体内',
    items: [
      calcItem('cell-seeding', '细胞计数/铺板', '血球板/孔板'),
      calcItem('animal-dosing', '动物给药', 'mg/kg 称量配液'),
    ],
  },
  {
    id: 'bench',
    label: '速查与计时',
    items: [
      calcItem('antibiotics', '抗生素速查', '母液与工作液'),
      calcItem('culture-vessels', '培养容器参数', '面积/液量换算'),
      calcItem('lab-timer', '实验计时器', '多通道倒计时'),
    ],
  },
];
