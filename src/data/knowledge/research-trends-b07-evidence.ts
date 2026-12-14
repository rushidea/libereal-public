export type ResearchArgumentChain = {
  chainId: string;
  displayOrder: number;
  questionOrigin: string;
  studyDesign: string;
  representativeResult: string;
  whatItSupports: string;
  whatItDoesNotSupport: string;
  sourceIds: string[];
};

export type ResearchProgressMilestone = {
  milestoneId: string;
  displayOrder: number;
  timeframe: string;
  title: string;
  researchQuestion: string;
  studyPath: string;
  keyFinding: string;
  evidenceLevel: string;
  boundary: string;
  sourceIds: string[];
};

export type ResearchApplicationScenario = {
  applicationId: string;
  displayOrder: number;
  area: string;
  context: string;
  studyQuestion: string;
  evidenceSummary: string;
  evidenceStage: string;
  boundary: string;
  sourceIds: string[];
};

export type ResearchTopicStructuredEvidence = {
  topicId: string;
  argumentChains: ResearchArgumentChain[];
  progressMilestones: ResearchProgressMilestone[];
  applicationScenarios: ResearchApplicationScenario[];
};

// H003 public fields from the reviewed argument, milestone, and application CSVs in docs/research-trends/B07.
export const b07TopicEvidenceById: Readonly<Record<string, ResearchTopicStructuredEvidence>> = {
  H003: {
    topicId: 'H003',
    argumentChains: [
      {
        chainId: 'H003-A01',
        displayOrder: 1,
        questionOrigin: '一组通用细胞染色和显微图像，能否保留比单一终点更多的生物学信息？',
        studyDesign: 'Cell Painting 用多通道染色记录细胞核、细胞质和多种细胞器，再从单细胞图像中提取形态特征。协议研究通过不同染料和实验设置比较形态检出与相似扰动的聚类表现。',
        representativeResult: '2021 年综述汇总了图像表型在疾病表型、作用方向和毒性研究中的应用；2023 年 Cell Painting v3 协议进一步简化步骤并降低部分染料用量，同时报告该流程在多种调整下仍能获得稳定输出。',
        whatItSupports: '图像可以成为可重复比较的多维表型读出，因此适合大规模筛选和后续模型分析。',
        whatItDoesNotSupport: '这些形态特征本身不说明靶点，也不证明两个扰动具有相同机制。',
        sourceIds: ['H003S001', 'H003S002', 'H003S003'],
      },
      {
        chainId: 'H003-A02',
        displayOrder: 2,
        questionOrigin: '有了多维表型后，下一个问题是：能否从通用图像预测实验人员原本需要另做的细胞健康检测？',
        studyDesign: '研究者在三种癌细胞系的 CRISPR 扰动中，同时采集 Cell Painting 图像和两个定制显微实验的 70 项细胞健康读出，包括增殖、凋亡、活性氧、DNA 损伤和细胞周期；随后用 1500 多种化合物的多剂量图像进行检验，并用正交实验核对预测。',
        representativeResult: '简单机器学习模型能够从 Cell Painting 图像预测多项细胞健康读出，研究报告成本不到定制检测的一半；化合物数据中的部分预测也得到正交读出验证。',
        whatItSupports: '通用形态图像可帮助估计部分已定义的细胞健康终点，并减少后续实验的候选范围。',
        whatItDoesNotSupport: '只在三种细胞系和指定读出中验证；不能推定所有细胞状态、毒性或疾病模型都能达到相同表现。',
        sourceIds: ['H003S009'],
      },
      {
        chainId: 'H003-A03',
        displayOrder: 3,
        questionOrigin: '模型用于筛选时，评价重点不只是分类分数，还包括后续实验能否更容易找到活性化合物。',
        studyDesign: '一项研究把单浓度活性读出与 Cell Painting 数据结合，在 140 个不同实验中训练活性预测模型，并通过实际实验检查优先化合物中的活性富集和骨架多样性。',
        representativeResult: '平均受试者工作特征曲线下面积（ROC-AUC）为 0.744±0.108；62% 的实验达到至少 0.7。实验验证显示优先选择的化合物中活性命中得到富集，同时保留了结构多样性。',
        whatItSupports: '在相似实验条件下，图像模型可用于缩小初筛规模和调整复测优先级。',
        whatItDoesNotSupport: '该结果不是所有靶点和实验体系的统一命中率，也不证明模型预测的作用机制正确。',
        sourceIds: ['H003S006'],
      },
      {
        chainId: 'H003-A04',
        displayOrder: 4,
        questionOrigin: '图像表型能否从工具研究走向疾病与遗传问题？',
        studyDesign: '后续研究把 Cell Painting 用于肺癌变异、抗病毒筛选和心脏成纤维细胞等问题，并把图像分类与遗传背景、疾病来源或后续实验读出相比较。',
        representativeResult: '这些研究报告了可区分的形态信号或可供复测的候选方向，说明同一分析框架能够迁移到不同研究问题；各研究的样本规模和验证层级并不相同。',
        whatItSupports: '疾病来源和遗传扰动可以在图像中形成可研究的表型，但是否有生物学意义取决于独立验证。',
        whatItDoesNotSupport: '不能从分类结果直接推断疾病机制、患者分层或治疗效果。',
        sourceIds: ['H003S010', 'H003S018', 'H003S019'],
      },
    ],
    progressMilestones: [
      {
        milestoneId: 'H003-P01',
        displayOrder: 1,
        timeframe: '2021–2023',
        title: '从固定染色流程到可比较的细胞表型',
        researchQuestion: '同一批细胞的多通道图像能否成为可重复的扰动读出？',
        studyPath: '在细胞绘图（Cell Painting）与高内涵成像中固定细胞类型、染色、板内对照和成像参数，再以孔位或单细胞特征比较化学与遗传扰动。',
        keyFinding: '多维形态特征可稳定地区分部分扰动状态，并为后续检索和排序提供统一读出。',
        evidenceLevel: '方法与协议证据',
        boundary: '这解决的是测量和比较问题；形态相近并不能证明共享靶点或作用机制。',
        sourceIds: ['H003S001', 'H003S002', 'H003S003'],
      },
      {
        milestoneId: 'H003-P02',
        displayOrder: 2,
        timeframe: '2024',
        title: '深度表征开始用于筛选候选并接受实验复测',
        researchQuestion: '图像表征能否提高大规模筛选的命中率和化学多样性？',
        studyPath: '在既有 Cell Painting 图像上训练或比较深度表征，并将模型优选的候选与随机或常规优选的复测结果比较。',
        keyFinding: '前瞻性筛选研究显示，基于细胞表型的优选可提高部分实验体系中的命中富集率，并保留更多结构多样的候选。',
        evidenceLevel: '算法预测并有复测',
        boundary: '提升只在所报告的细胞、剂量、时间窗和复测读出内成立；候选排序不是活性、选择性或机制的结论。',
        sourceIds: ['H003S006', 'H003S007', 'H003S017', 'H003S018'],
      },
      {
        milestoneId: 'H003-P03',
        displayOrder: 3,
        timeframe: '2025',
        title: '遗传扰动图谱开始把形态变化用于寻找基因功能线索',
        researchQuestion: '细胞形态能否帮助连接基因扰动与细胞状态？',
        studyPath: '对大规模基因缺失、过表达或变异进行图像采集和特征比较，并以重复实验或已知生物学关系评价信号。',
        keyFinding: '人类细胞形态图谱显示，不同遗传扰动可产生可比较的形态状态，为基因功能线索和变异优先级提供资源。',
        evidenceLevel: '遗传扰动图谱与关联证据',
        boundary: '图谱中的近邻关系是待验证的功能线索；不能据此直接判定基因功能或疾病因果性。',
        sourceIds: ['H003S004', 'H003S005', 'H003S010'],
      },
      {
        milestoneId: 'H003-P04',
        displayOrder: 4,
        timeframe: '2026',
        title: '表征空间的质量需要按研究任务重新检验',
        researchQuestion: '预训练特征空间是否真的保留了研究者关心的生物学关系？',
        studyPath: '在同一 JUMP-MOA 参考板上比较多个预训练表征，分别评价活性、扰动区分度和作用机制检索表现。',
        keyFinding: '不同表征都可通过基础的活性和区分度检查，但对具体作用机制注释的恢复并不相同，说明通用图像质量不能替代任务相关验证。',
        evidenceLevel: '基准比较证据',
        boundary: '结果来自特定细胞系、参考板与机制标签；不能外推为某一模型在所有疾病或细胞类型中更可靠。',
        sourceIds: ['H003S023', 'H003S007', 'H003S014'],
      },
      {
        milestoneId: 'H003-P05',
        displayOrder: 5,
        timeframe: '2026',
        title: '表型筛选开始把感染、药物与细胞健康放在同一读出中',
        researchQuestion: '图像表型能否发现常规细胞病变或抗体测定未覆盖的候选？',
        studyPath: '在病毒感染细胞和复用药物库中进行 Cell Painting，筛出能逆转感染相关形态的候选，并处理磷脂沉积等混杂因素。',
        keyFinding: '研究报告了感染状态的形态识别及候选抗病毒化合物；时间分辨高内涵成像也可区分 EGFR 与 c-Met 的转运相关表型。',
        evidenceLevel: '原始筛选与正交排除',
        boundary: '这些工作说明图像可生成可复测的候选和读出，不能据此推断人体抗病毒疗效或肿瘤治疗获益。',
        sourceIds: ['H003S021', 'H003S022'],
      },
    ],
    applicationScenarios: [
      {
        applicationId: 'H003-A01',
        displayOrder: 1,
        area: '化合物筛选与候选优选',
        context: '药物发现、毒性与再利用研究',
        studyQuestion: '高维细胞形态是否可减少进入复测的候选空间？',
        evidenceSummary: '在特定筛选体系中，细胞绘图（Cell Painting）表征可用于富集命中、维持结构多样性，或发现常规细胞病变与抗体测定未覆盖的候选。',
        evidenceStage: '体外筛选与复测',
        boundary: '候选优先级不等于已证实的活性、选择性、靶点或人体疗效。',
        sourceIds: ['H003S006', 'H003S018', 'H003S021'],
      },
      {
        applicationId: 'H003-A02',
        displayOrder: 2,
        area: '遗传变异功能线索',
        context: '肺癌相关变异与大规模基因扰动研究',
        studyQuestion: '图像形态能否为变异和基因扰动提供可实验追踪的线索？',
        evidenceSummary: '细胞绘图可比较部分肺癌变异或大规模遗传扰动造成的表型，并用于安排后续功能实验。',
        evidenceStage: '细胞模型与关联线索',
        boundary: '形态表型不能单独完成变异致病性判定；需要独立遗传、蛋白或功能读出。',
        sourceIds: ['H003S004', 'H003S005', 'H003S010'],
      },
      {
        applicationId: 'H003-A03',
        displayOrder: 3,
        area: '疾病相关细胞状态研究',
        context: '心力衰竭成纤维细胞与病毒感染细胞',
        studyQuestion: '图像表型能否区分疾病或感染相关细胞状态？',
        evidenceSummary: '研究已在患者来源心脏成纤维细胞和感染细胞模型中观察到可区分的形态特征，并用于提出状态与候选干预线索。',
        evidenceStage: '患者来源细胞与体外感染模型',
        boundary: '患者来源细胞的体外表型不等于临床诊断指标；感染细胞中的候选也不等于抗病毒治疗证据。',
        sourceIds: ['H003S019', 'H003S021'],
      },
      {
        applicationId: 'H003-A04',
        displayOrder: 4,
        area: '受体转运与肿瘤相关机制研究',
        context: 'EGFR 与 c-Met 信号和胞内转运',
        studyQuestion: '高内涵成像能否比较受体转运状态及其相关脂质读出？',
        evidenceSummary: '时间分辨成像在 A549 细胞中描绘了 EGFR 与 c-Met 降解受阻时不同的转运与磷脂相关表型。',
        evidenceStage: '细胞系机制研究',
        boundary: '研究提出候选读出，不证明患者肿瘤中的耐药机制或治疗反应。',
        sourceIds: ['H003S022'],
      },
    ],
  },
};
