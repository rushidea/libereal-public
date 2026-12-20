import type { ProtocolCategory, ProtocolDifficulty, ProtocolIconName } from './protocol-taxonomy';

export type ProtocolSummaryItem = {
  id: string;
  title: string;
  category: ProtocolCategory | string;
  icon: ProtocolIconName | string;
  iconColor: string;
  bgColor: string;
  difficulty: ProtocolDifficulty;
  duration: string;
  description: string;
  aliases?: string[];
};

export const PROTOCOL_SUMMARY_ITEMS: ProtocolSummaryItem[] = [
  {
    "id": "western-blot",
    "title": "Western Blot 实验指南",
    "category": "蛋白检测",
    "icon": "Activity",
    "iconColor": "text-blue-600",
    "bgColor": "bg-blue-50",
    "difficulty": "中级",
    "duration": "2-3天",
    "description": "从蛋白提取到显影的完整 Western Blot 实验流程，适用于检测细胞或组织中目标蛋白的表达水平。",
    "aliases": [
      "WB",
      "Western",
      "免疫印迹",
      "蛋白印迹",
      "Immunoblot",
      "SDS-PAGE转膜"
    ]
  },
  {
    "id": "elisa-sandwich",
    "title": "酶联免疫吸附试验（ELISA）操作指南",
    "category": "免疫检测",
    "icon": "Droplets",
    "iconColor": "text-green-600",
    "bgColor": "bg-green-50",
    "difficulty": "基础",
    "duration": "4-5小时",
    "description": "双抗体夹心法 ELISA，适用于检测血清、细胞上清或组织匀浆中目标蛋白的浓度。",
    "aliases": [
      "ELISA",
      "双抗夹心",
      "酶联免疫",
      "Sandwich ELISA",
      "细胞因子定量",
      "TMB显色"
    ]
  },
  {
    "id": "cell-cultivation",
    "title": "细胞培养基础实验指南",
    "category": "细胞培养",
    "icon": "FlaskConical",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "基础",
    "duration": "持续维护",
    "description": "贴壁细胞复苏、传代、冻存及日常无菌培养管理与污染防控的标准流程。",
    "aliases": [
      "细胞培养",
      "传代",
      "贴壁细胞",
      "Cell culture",
      "Passaging",
      "细胞换液"
    ]
  },
  {
    "id": "immunofluorescence",
    "title": "免疫荧光染色实验指南",
    "category": "细胞成像",
    "icon": "Microscope",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "用于检测贴壁细胞或冰冻切片中目标蛋白的亚细胞定位与共定位分析。",
    "aliases": [
      "IF",
      "免疫荧光",
      "ICC",
      "细胞爬片染色",
      "共聚焦染色",
      "Immunofluorescence"
    ]
  },
  {
    "id": "ihc",
    "title": "免疫组织化学 (IHC) 实验指南",
    "category": "细胞成像",
    "icon": "Microscope",
    "iconColor": "text-red-600",
    "bgColor": "bg-red-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "用于石蜡或冰冻组织切片中目标蛋白的原位定性与半定量检测，兼顾形态学结构定位。",
    "aliases": [
      "IHC",
      "免疫组化",
      "石蜡切片染色",
      "抗原修复",
      "Immunohistochemistry",
      "DAB显色"
    ]
  },
  {
    "id": "fish",
    "title": "荧光原位杂交（FISH）实验指南",
    "category": "细胞结构与功能",
    "icon": "Microscope",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "Fluorescence In Situ Hybridization（FISH）是一种利用荧光标记的探针与目标核酸（DNA 或 RNA）原位杂交的技术，可在保持组织/细胞结构的前提下检测特定核酸序列的空间分布。广泛应用于基因组定位、染色体异常检测、RNA 表达定位等研究。",
    "aliases": [
      "FISH",
      "荧光原位杂交",
      "染色体杂交",
      "原位杂交",
      "RNA-FISH",
      "DNA-FISH"
    ]
  },
  {
    "id": "pcr",
    "title": "PCR / RT-PCR 实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "基础",
    "duration": "3-5小时",
    "description": "常规 PCR 和两步法逆转录 RT-PCR 的标准操作流程，涵盖引物设计、体系配制与琼脂糖电泳条带验证。",
    "aliases": [
      "PCR",
      "聚合酶链式反应",
      "常规PCR",
      "DNA扩增",
      "Polymerase Chain Reaction"
    ]
  },
  {
    "id": "immunoprecipitation",
    "title": "免疫沉淀 (IP / Co-IP) 实验指南",
    "category": "蛋白研究",
    "icon": "Brain",
    "iconColor": "text-cyan-600",
    "bgColor": "bg-cyan-50",
    "difficulty": "高级",
    "duration": "1-2天",
    "description": "利用特异性抗体和 Protein A/G 磁珠或琼脂糖珠富集目标蛋白及其天然蛋白复合物。",
    "aliases": [
      "IP",
      "免疫沉淀",
      "蛋白沉淀",
      "Protein A/G磁珠",
      "Immunoprecipitation"
    ]
  },
  {
    "id": "flow-cytometry",
    "title": "流式细胞术实验指南",
    "category": "细胞分析",
    "icon": "BarChart3",
    "iconColor": "text-orange-600",
    "bgColor": "bg-orange-50",
    "difficulty": "中级",
    "duration": "3-4小时",
    "description": "用于多参数定量分析单个细胞表面标志物、胞内蛋白、细胞活力与表面表型分群。",
    "aliases": [
      "FCM",
      "FACS",
      "流式细胞术",
      "多色流式",
      "Flow cytometry",
      "免疫分型"
    ]
  },
  {
    "id": "elispot",
    "title": "ELISPOT 酶联免疫斑点检测指南",
    "category": "免疫检测",
    "icon": "CircleDot",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "中级",
    "duration": "2-3天",
    "description": "单细胞分辨率下定量检测分泌特定细胞因子（如 IFN-γ、IL-2）或抗体的活性免疫细胞频率。",
    "aliases": [
      "ELISPOT",
      "酶联免疫斑点",
      "T细胞分泌检测",
      "IFN-gamma斑点",
      "斑点计数"
    ]
  },
  {
    "id": "single-cell-rna-seq",
    "title": "单细胞转录组测序 (scRNA-seq) 实验指南",
    "category": "单细胞分析",
    "icon": "Dna",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "高级",
    "duration": "2-5天",
    "description": "单细胞转录组测序技术，用于在单细胞分辨率解析组织异质性、发育轨迹及罕见细胞亚群。",
    "aliases": [
      "scRNA-seq",
      "单细胞转录组",
      "10x Genomics",
      "单细胞测序",
      "Single-cell RNA-seq"
    ]
  },
  {
    "id": "magnetic-bead-sorting",
    "title": "磁珠分选 (MACS) 实验指南",
    "category": "磁珠分选",
    "icon": "Activity",
    "iconColor": "text-sky-600",
    "bgColor": "bg-sky-50",
    "difficulty": "中级",
    "duration": "2-4小时",
    "description": "磁性激活细胞分选（MACS）技术，利用偶联抗体的磁性微珠快速富集或负选特定细胞亚群。",
    "aliases": [
      "MACS",
      "磁珠分选",
      "阳性分选",
      "阴性分选",
      "Magnetic cell sorting",
      "LS柱分选"
    ]
  },
  {
    "id": "radioimmunoassay",
    "title": "放射免疫测定 (RIA) 实验指南",
    "category": "放射免疫",
    "icon": "Activity",
    "iconColor": "text-orange-600",
    "bgColor": "bg-orange-50",
    "difficulty": "高级",
    "duration": "1-3天",
    "description": "利用放射性同位素标记配体与未标记抗原竞争结合有限抗体的超灵敏定量检测技术。",
    "aliases": [
      "RIA",
      "放射免疫",
      "放免分析",
      "同位素免疫检测",
      "Radioimmunoassay"
    ]
  },
  {
    "id": "immune-cell-isolation",
    "title": "免疫细胞分离与纯化指南（密度梯度离心法）",
    "category": "细胞分离",
    "icon": "FlaskConical",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "中级",
    "duration": "2-3小时",
    "description": "利用 Ficoll 或 Percoll 密度梯度介质从外周血、骨髓或组织悬液中高效分离单个核细胞 (PBMC) 及亚群。",
    "aliases": [
      "PBMC分离",
      "免疫细胞分离",
      "Ficoll",
      "Percoll",
      "密度梯度淋巴细胞",
      "TIL分离"
    ]
  },
  {
    "id": "sirna-transfection",
    "title": "siRNA 转染实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "利用 Lipofectamine RNAiMAX 等阳离子脂质体将化学合成 siRNA 高效导入细胞实现靶基因瞬时沉默。",
    "aliases": [
      "siRNA转染",
      "RNAi",
      "基因沉默",
      "siRNA敲降",
      "Lipofectamine RNAiMAX"
    ]
  },
  {
    "id": "sirna-knockdown-validation",
    "title": "siRNA 敲降效果验证实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "中级",
    "duration": "1-3天",
    "description": "从 mRNA（qRT-PCR）和蛋白表达（Western Blot）双维度验证 siRNA 沉默效率及下游功能表型。",
    "aliases": [
      "siRNA验证",
      "敲降效率验证",
      "RNAi验证",
      "mRNA敲降",
      "Knockdown validation"
    ]
  },
  {
    "id": "shrna-virus-packaging",
    "title": "shRNA 慢病毒包装与稳转细胞株构建指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "高级",
    "duration": "1周",
    "description": "利用三质粒（或二代/三代）慢病毒包装系统制备高滴度 shRNA 慢病毒并筛选建立稳定基因敲降细胞系。",
    "aliases": [
      "shRNA",
      "慢病毒包装",
      "shRNA稳定敲降",
      "三质粒包装",
      "Lentivirus shRNA"
    ]
  },
  {
    "id": "crispr-cas9",
    "title": "CRISPR-Cas9 基因编辑实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "高级",
    "duration": "2-3周",
    "description": "通过 sgRNA 引导 Cas9 核酸酶在特定基因组位点产生双链断裂，实现基因敲除 (KO) 或定点敲入 (KI)。",
    "aliases": [
      "CRISPR",
      "Cas9",
      "基因敲除",
      "KO细胞株",
      "sgRNA编辑",
      "Gene knockout"
    ]
  },
  {
    "id": "mirna-extraction",
    "title": "miRNA 提取与纯化实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "基础",
    "duration": "2-3小时",
    "description": "从细胞、组织及血浆/血清样本中高效保留并提取 18–30 nt 小分子 RNA (miRNA) 的操作规范。",
    "aliases": [
      "miRNA提取",
      "小RNA提取",
      "microRNA",
      "miRNeasy",
      "Small RNA extraction"
    ]
  },
  {
    "id": "mirna-seq",
    "title": "miRNA 表达谱分析（miRNA-seq）实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "中级",
    "duration": "2-3天",
    "description": "高通量全小 RNA 文库构建与测序，用于全面定量已知 miRNA、发现新 miRNA 及序列异构体 (isomiRs)。",
    "aliases": [
      "miRNA-seq",
      "小RNA测序",
      "Small RNA-seq",
      "microRNA测序",
      "sRNA建库"
    ]
  },
  {
    "id": "mirna-qpcr-lna",
    "title": "miRNA qPCR 检测（茎环法 / 加尾法）实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "中级",
    "duration": "4-5小时",
    "description": "利用茎环法特异性逆转录结合 LNA 锁核酸修饰或通用加尾法对 20–24 nt 超短 miRNA 实现高特异性定量检测。",
    "aliases": [
      "miRNA qPCR",
      "茎环qPCR",
      "LNA qPCR",
      "Stem-loop",
      "microRNA定量"
    ]
  },
  {
    "id": "mirna-mimics-inhibitors",
    "title": "miRNA mimics / inhibitors 转染实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "使用化学合成双链模拟物 (mimics) 进行功能获得过表达，或单链抑制剂 (inhibitors) 封闭内源 miRNA 进行功能缺失研究。",
    "aliases": [
      "miRNA mimics",
      "miRNA inhibitor",
      "过表达模拟物",
      "antagomir",
      "小RNA转染"
    ]
  },
  {
    "id": "mirna-target-validation",
    "title": "miRNA 靶基因预测与验证实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-pink-600",
    "bgColor": "bg-pink-50",
    "difficulty": "中级",
    "duration": "2-3天",
    "description": "结合生信数据库交集预测、双荧光素酶报告基因定点突变验证与内源表达调控及 Rescue 拯救实验的完整证据链。",
    "aliases": [
      "miRNA靶基因验证",
      "3-UTR结合",
      "ceRNA验证",
      "Target validation",
      "RISC验证"
    ]
  },
  {
    "id": "dual-luciferase-reporter",
    "title": "双荧光素酶报告基因实验指南",
    "category": "分子生物学",
    "icon": "Activity",
    "iconColor": "text-orange-600",
    "bgColor": "bg-orange-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "定量检测启动子转录调控活性或 3′ UTR 靶向调控的标准双荧光素酶报告体系，广泛应用于 miRNA 靶基因与转录因子研究。",
    "aliases": [
      "双荧光素酶",
      "Dual-Luciferase",
      "报告基因",
      "启动子活性",
      "Firefly Renilla"
    ]
  },
  {
    "id": "mirna-body-fluid-ultrasensitive",
    "title": "体液 miRNA 超敏检测（SE-SPTM-PCR）实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-cyan-600",
    "bgColor": "bg-cyan-50",
    "difficulty": "高级",
    "duration": "1-2天",
    "description": "针对血浆、血清、尿液等极低丰度体液样本（<1 ng/mL），结合选择性捕获探针与磁珠富集及茎环 qPCR 实现 fM 级超敏定量。",
    "aliases": [
      "体液miRNA",
      "血清miRNA",
      "外泌体miRNA",
      "超灵敏miRNA",
      "循环小RNA"
    ]
  },
  {
    "id": "lncrna-transcriptome-seq",
    "title": "lncRNA 全转录组测序（Whole Transcriptome Sequencing）实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "中级",
    "duration": "2-3天",
    "description": "通过 Ribo-Zero 核糖体去除结合 dUTP 链特异性建库，同步解析样本中的 mRNA、lncRNA 与 circRNA 及其共表达/ceRNA 调控网络。",
    "aliases": [
      "lncRNA测序",
      "链特异性转录组",
      "Strand-specific RNA-seq",
      "长链非编码RNA"
    ]
  },
  {
    "id": "lncrna-crispr-screen",
    "title": "CRISPR lncRNA 功能性筛选实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "高级",
    "duration": "1-2周",
    "description": "利用成对 sgRNA 介导大片段删除、剪接位点突变或 CRISPRi 文库对长链非编码 RNA 进行高通量功能基因筛选。",
    "aliases": [
      "lncRNA筛选",
      "CRISPRi筛选",
      "CRISPRa",
      "非编码RNA文库",
      "Pooled screen"
    ]
  },
  {
    "id": "lncrna-gain-loss",
    "title": "lncRNA 功能获得与缺失研究实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "依据 lncRNA 的核/质亚细胞定位匹配适配的沉默工具（siRNA vs ASO）及过表达与反式/顺式功能验证策略。",
    "aliases": [
      "lncRNA过表达",
      "ASO敲降",
      "GapmeR",
      "LNA GapmeR",
      "lncRNA功能验证"
    ]
  },
  {
    "id": "lncrna-subcellular-localization",
    "title": "lncRNA 亚细胞定位实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "中级",
    "duration": "3-4小时",
    "description": "通过细胞核质分离联合 qPCR 定量以及单分子 RNA-FISH 成像精确定位 lncRNA 在细胞核或细胞质中的分布比例。",
    "aliases": [
      "lncRNA核质定位",
      "亚细胞定位",
      "核质分离RNA",
      "RNA-FISH定位",
      "Subcellular fractionation"
    ]
  },
  {
    "id": "lncrna-interaction-capture",
    "title": "lncRNA 互作分子捕获实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-pink-600",
    "bgColor": "bg-pink-50",
    "difficulty": "高级",
    "duration": "2-3天",
    "description": "利用反义探针亲和捕获 (ChIRP-seq / ChIRP-MS) 与蛋白免疫沉淀 (RIP-seq) 解析 lncRNA 结合的染色质 DNA、蛋白或靶 RNA。",
    "aliases": [
      "ChIRP",
      "RAP",
      "RNA pull-down",
      "RIP",
      "lncRNA互作蛋白",
      "ChIRP-MS"
    ]
  },
  {
    "id": "chip-seq",
    "title": "染色质免疫共沉淀（ChIP / ChIP-seq）实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-blue-600",
    "bgColor": "bg-blue-50",
    "difficulty": "高级",
    "duration": "2-3天",
    "description": "体内原位固定转录因子或组蛋白修饰与基因组 DNA 的结合状态，结合 qPCR 或测序精确定位基因组顺式调控结合峰。",
    "aliases": [
      "ChIP-seq",
      "ChIP",
      "染色质免疫共沉淀",
      "转录因子结合",
      "组蛋白修饰测序"
    ]
  },
  {
    "id": "coip",
    "title": "免疫共沉淀（Co-IP）实验指南",
    "category": "蛋白研究",
    "icon": "Brain",
    "iconColor": "text-cyan-600",
    "bgColor": "bg-cyan-50",
    "difficulty": "高级",
    "duration": "1-2天",
    "description": "研究蛋白-蛋白天然相互作用的核心实验，联合 Western Blot 验证已知互作或联用 LC-MS/MS 质谱筛选未知互作伴侣。",
    "aliases": [
      "Co-IP",
      "CoIP",
      "免疫共沉淀",
      "蛋白互作验证",
      "Protein-protein interaction"
    ]
  },
  {
    "id": "molecular-cloning",
    "title": "分子克隆与重组蛋白表达实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "中级",
    "duration": "3-5天",
    "description": "涵盖目的基因高保真扩增、无缝克隆/酶切连接、菌落验证以及原核大肠杆菌诱导与亲和层析纯化的全套流程。",
    "aliases": [
      "分子克隆",
      "酶切连接",
      "载体构建",
      "Subcloning",
      "限制性内切酶",
      "T4连接"
    ]
  },
  {
    "id": "single-cell-multiomics",
    "title": "单细胞测序与空间组学技术实验指南",
    "category": "单细胞分析",
    "icon": "Activity",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "高级",
    "duration": "1-3天",
    "description": "整合单细胞转录组 (scRNA-seq)、染色质可及性 (scATAC-seq)、单细胞表面蛋白条形码 (CITE-seq) 与高分辨空间原位多组学技术路线。",
    "aliases": [
      "单细胞多组学",
      "Multiome",
      "scRNA+scATAC",
      "单细胞联合测序",
      "Single-cell multiomics"
    ]
  },
  {
    "id": "qpcr-qrtpcr",
    "title": "qRT-PCR（实时荧光定量 PCR）实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-green-600",
    "bgColor": "bg-green-50",
    "difficulty": "基础",
    "duration": "4-5小时",
    "description": "检测特定基因 mRNA 相对或绝对表达量最灵敏精准的标准方法，包括 RNA 提取、逆转录、引物验证与 2^-ΔΔCt 定量分析。",
    "aliases": [
      "qPCR",
      "qRT-PCR",
      "RT-qPCR",
      "荧光定量PCR",
      "SYBR Green",
      "ΔΔCt",
      "TaqMan"
    ]
  },
  {
    "id": "bca-protein-assay",
    "title": "BCA 法蛋白浓度测定实验指南",
    "category": "蛋白检测",
    "icon": "Activity",
    "iconColor": "text-blue-600",
    "bgColor": "bg-blue-50",
    "difficulty": "基础",
    "duration": "1小时",
    "description": "基于碱性环境下蛋白还原 Cu²⁺ 并与 BCA 显色生成稳定紫色络合物（OD562 测定），高度兼容 RIPA 等去垢剂裂解液的标准蛋白定量流程。",
    "aliases": [
      "BCA",
      "蛋白定量",
      "BCA浓度测定",
      "Bradford替代",
      "Protein quantification",
      "OD562"
    ]
  },
  {
    "id": "cck8-cell-viability",
    "title": "CCK-8 细胞增殖与毒性检测实验指南",
    "category": "细胞分析",
    "icon": "BarChart3",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "基础",
    "duration": "2-4小时",
    "description": "利用水溶性四氮唑盐 WST-8 被活细胞线粒体脱氢酶还原生成橙黄色甲臜染料的原理（OD450），无放射性且操作简便的高通量细胞活力与药敏 IC50 检测方案。",
    "aliases": [
      "CCK-8",
      "CCK8",
      "MTT",
      "细胞增殖",
      "细胞活性",
      "IC50毒理",
      "Cell viability"
    ]
  },
  {
    "id": "transwell-migration-invasion",
    "title": "Transwell 细胞迁移与侵袭实验指南",
    "category": "细胞分析",
    "icon": "Microscope",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "采用 8.0 μm 聚碳酸酯微孔小室测定肿瘤细胞或免疫细胞穿过微孔（迁移）及穿过基质胶 Matrigel 屏障（侵袭）的能力。",
    "aliases": [
      "Transwell",
      "细胞迁移",
      "细胞侵袭",
      "Matrigel侵袭",
      "Migration",
      "Invasion"
    ]
  },
  {
    "id": "wound-healing-assay",
    "title": "细胞划痕愈合（Wound Healing）实验指南",
    "category": "细胞分析",
    "icon": "BarChart3",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "基础",
    "duration": "1-2天",
    "description": "在单层融合贴壁细胞上制造宽度均一的空白划痕区域，追踪不同时间点细胞平面迁移覆盖缺口的动态过程。",
    "aliases": [
      "划痕实验",
      "Wound healing",
      "Scratch assay",
      "平面迁移",
      "愈合速率"
    ]
  },
  {
    "id": "annexin-v-apoptosis",
    "title": "Annexin V / PI 流式细胞凋亡检测实验指南",
    "category": "细胞分析",
    "icon": "BarChart3",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "基础",
    "duration": "1-2小时",
    "description": "利用 Annexin V 钙依赖性结合早期凋亡细胞外翻磷脂酰丝氨酸 (PS) 与 PI/7-AAD 染料区分早期凋亡、晚期凋亡和坏死细胞。",
    "aliases": [
      "Annexin V",
      "细胞凋亡",
      "PI双染",
      "Apoptosis",
      "流式凋亡",
      "早期凋亡"
    ]
  },
  {
    "id": "cell-cycle-pi-flow",
    "title": "PI 染色流式细胞周期检测实验指南",
    "category": "细胞分析",
    "icon": "BarChart3",
    "iconColor": "text-orange-600",
    "bgColor": "bg-orange-50",
    "difficulty": "中级",
    "duration": "2-3小时",
    "description": "经 70% 预冷乙醇固定及 RNase A 消化去除 RNA 后，利用碘化丙啶 (PI) 化学计量嵌合双链 DNA 测定 G0/G1、S 与 G2/M 期细胞比例。",
    "aliases": [
      "细胞周期",
      "Cell cycle",
      "PI染色",
      "G0/G1/S/G2",
      "DNA倍体分析",
      "RNase A"
    ]
  },
  {
    "id": "plasmid-extraction-transformation",
    "title": "质粒转化、扩增与无内毒素抽提实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "基础",
    "duration": "1-2天",
    "description": "规范的大肠杆菌热激转化、甘油菌保存以及面向哺乳动物细胞转染的高纯度无内毒素 (Endotoxin-Free) 质粒中/大提流程。",
    "aliases": [
      "质粒提取",
      "大肠杆菌转化",
      "小提中提",
      "热激转化",
      "Plasmid miniprep",
      "Transformation"
    ]
  },
  {
    "id": "dna-agarose-electrophoresis",
    "title": "DNA 琼脂糖凝胶电泳与切胶回收指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "基础",
    "duration": "1-2小时",
    "description": "基于片段大小在 TAE/TBE 缓冲体系中精准分离 PCR 扩增产物与酶切片段，以及高得率不损伤 DNA 的切胶回收规范。",
    "aliases": [
      "琼脂糖电泳",
      "跑胶",
      "DNA电泳",
      "Agarose gel",
      "凝胶成像",
      "核酸电泳"
    ]
  },
  {
    "id": "exosome-isolation",
    "title": "外泌体超速离心分离与鉴定指南",
    "category": "细胞分离",
    "icon": "FlaskConical",
    "iconColor": "text-sky-600",
    "bgColor": "bg-sky-50",
    "difficulty": "高级",
    "duration": "1-2天",
    "description": "采用梯度差速离心去除死细胞与大囊泡后，经 100,000 × g 超速离心分离高纯度细胞外囊泡/外泌体并遵循 MISEV2018/2023 标准进行三大鉴定。",
    "aliases": [
      "外泌体",
      "Exosome",
      "细胞外囊泡",
      "EV分离",
      "超速离心",
      "NTA粒径"
    ]
  },
  {
    "id": "coomassie-silver-staining",
    "title": "SDS-PAGE 考马斯亮蓝染色与高敏银染指南",
    "category": "蛋白检测",
    "icon": "Activity",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "基础",
    "duration": "2-4小时",
    "description": "用于评估纯化重组蛋白纯度或 Co-IP 下拉蛋白差异条带的可视化凝胶染色，兼顾常规考亮蓝快速染色与纳克级高灵敏度银染。",
    "aliases": [
      "考马斯亮蓝",
      "银染",
      "Coomassie",
      "Silver stain",
      "SDS-PAGE染色",
      "蛋白胶染"
    ]
  },
  {
    "id": "cell-revival-cryopreservation",
    "title": "细胞复苏与梯度程序冻存标准规程",
    "category": "细胞培养",
    "icon": "FlaskConical",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "基础",
    "duration": "复苏 30 分钟 / 冻存 1 小时+过夜",
    "description": "规范化细胞「快融慢冻」操作流程，涵盖 37℃ 速融去 DMSO、温和离心换液、冷配冻存液及 -1℃/min 梯度降温转入液氮气相保存。",
    "aliases": [
      "细胞复苏",
      "细胞冻存",
      "DMSO",
      "Mr. Frosty",
      "程序降温",
      "液氮气相",
      "cell revival",
      "cryopreservation"
    ]
  },
  {
    "id": "suspension-cell-culture",
    "title": "悬浮细胞传代、半量换液与密度维持指南",
    "category": "细胞培养",
    "icon": "FlaskConical",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "基础",
    "duration": "日常操作 20 分钟",
    "description": "针对 Jurkat、THP-1、K562 与杂交瘤等常见悬浮细胞系，明确透气瓶体摆放、半量换液与离心传代切换策略、最佳密度区间及特殊添加物维持要点。",
    "aliases": [
      "悬浮细胞",
      "Jurkat",
      "THP-1",
      "K562",
      "杂交瘤",
      "半量换液",
      "β-巯基乙醇",
      "suspension cell culture"
    ]
  },
  {
    "id": "hemocytometer-trypan-blue-counting",
    "title": "血球计数板与台盼蓝活率测定实验指南",
    "category": "细胞培养",
    "icon": "BarChart3",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "基础",
    "duration": "10–15 分钟",
    "description": "基于改进型 Neubauer 血球计数板与 0.4% 台盼蓝排斥法的细胞密度及活率精准测定规程，涵盖计时红线、压线计法规则与稀释换算公式。",
    "aliases": [
      "血球计数板",
      "台盼蓝",
      "Neubauer",
      "细胞计数",
      "活率测定",
      "Trypan Blue",
      "hemocytometer",
      "cell counting"
    ]
  },
  {
    "id": "mycoplasma-detection-elimination",
    "title": "支原体污染 PCR / 荧光排查与清除规程",
    "category": "细胞培养",
    "icon": "Microscope",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "中级",
    "duration": "检测 2–3 小时 / 清除 14 天",
    "description": "涵盖取样前停抗硬性要求、16S rRNA 巢式或常规 PCR 与 Hoechst 33258 荧光核外小体双验证，以及 Plasmocin/BM-Cyclin 隔离清除与复检闭环。",
    "aliases": [
      "支原体检测",
      "支原体清除",
      "Hoechst 33258",
      "Plasmocin",
      "BM-Cyclin",
      "mycoplasma",
      "PCR detection",
      "细胞质控"
    ]
  },
  {
    "id": "cell-contamination-troubleshooting",
    "title": "细胞细菌、真菌与黑胶虫污染鉴别及应急处理指南",
    "category": "细胞培养",
    "icon": "Microscope",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "基础",
    "duration": "鉴别 15 分钟 / 消杀 1 小时",
    "description": "系统区分细菌、真菌/酵母、支原体、「黑胶虫」碎片与血清磷酸钙析出结晶，明确不同污染类型的镜下特征及高压灭菌弃置与抢救决策边界。",
    "aliases": [
      "细胞污染",
      "细菌污染",
      "真菌污染",
      "酵母污染",
      "黑胶虫",
      "血清沉淀",
      "contamination",
      "troubleshooting"
    ]
  },
  {
    "id": "primary-adherent-cell-isolation",
    "title": "原代成纤维细胞与上皮细胞组织块及酶消化分离培养指南",
    "category": "细胞培养",
    "icon": "FlaskConical",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "中级",
    "duration": "分离 2–4 小时 / 爬出 5–10 天",
    "description": "对比组织块贴壁爬出法与胶原酶/中性蛋白酶消化法的操作适用边界，规范无菌 1 mm³ 碎块处理、微液面防漂及 30–60 分钟差速贴壁纯化流程。",
    "aliases": [
      "原代细胞分离",
      "组织块法",
      "酶消化法",
      "差速贴壁",
      "成纤维细胞",
      "上皮细胞",
      "primary cell isolation",
      "collagenase"
    ]
  },
  {
    "id": "plasmid-transfection-lipo-electro",
    "title": "质粒脂质体转染与电转染参数优化指南",
    "category": "细胞培养",
    "icon": "Dna",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "中级",
    "duration": "准备与转染 1–2 小时 / 检测 24–48 小时",
    "description": "覆盖无内毒素质粒质量红线、Opti-MEM 无血清复合与无双抗窗口要求、脂质体比例梯度滴定以及难转细胞电穿孔恢复与 GFP 质控流程。",
    "aliases": [
      "质粒转染",
      "脂质体转染",
      "Lipofectamine",
      "电转染",
      "电穿孔",
      "Opti-MEM",
      "plasmid transfection",
      "electroporation"
    ]
  },
  {
    "id": "monoclonal-stable-cell-line",
    "title": "慢病毒感染、抗生素药筛杀灭曲线与单克隆稳转株构建指南",
    "category": "细胞培养",
    "icon": "Dna",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "2–5 周（含药筛与单克隆扩增）",
    "description": "完整涵盖亲本细胞抗生素 7–10 天杀灭曲线摸索、慢病毒 MOI 优化与 Polybrene 助染、96 孔板有限稀释单克隆核查，以及 WB/qPCR 验证与早代建库。",
    "aliases": [
      "稳转细胞株",
      "慢病毒感染",
      "杀灭曲线",
      "Puromycin",
      "有限稀释",
      "单克隆筛选",
      "MOI",
      "stable cell line"
    ]
  },
  {
    "id": "serum-starvation-sync-coculture",
    "title": "血清饥饿细胞周期同步化与非接触式共培养指南",
    "category": "细胞培养",
    "icon": "CircleDot",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "中级",
    "duration": "1–3 天",
    "description": "涵盖低血清 G0/G1 期阻滞与双胸苷 S 期阻滞两种细胞周期同步化方法，并规范 Transwell 0.4 μm 非接触共培养与 3.0–8.0 μm 迁移侵袭小室选型红线。",
    "aliases": [
      "血清饥饿",
      "细胞周期同步化",
      "双胸苷阻滞",
      "非接触共培养",
      "Transwell共培养",
      "0.4μm小室",
      "serum starvation",
      "co-culture"
    ]
  },
  {
    "id": "primary-neuron-culture",
    "title": "原代海马与皮层神经元分离及无血清维持培养指南",
    "category": "细胞培养",
    "icon": "Brain",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "包被过夜 + 分离 3 小时 / 培养 14–21 天",
    "description": "标准啮齿类 E16–E18 胎鼠或 P0–P1 乳鼠海马/皮层原代神经元分离规程，涵盖 PDL 包被清洗、彻底剥离脑膜、木瓜蛋白酶温和消化及 Neurobasal/B27 无血清长周期维护。",
    "aliases": [
      "原代神经元",
      "海马神经元",
      "皮层神经元",
      "Neurobasal",
      "B27",
      "Poly-D-Lysine",
      "Ara-C",
      "primary neuron culture"
    ]
  },
  {
    "id": "primary-astrocyte-microglia-culture",
    "title": "原代星形胶质细胞与小胶质细胞混合培养及摇床振荡纯化指南",
    "category": "细胞培养",
    "icon": "Brain",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "混合培养 10–14 天 / 摇床纯化 1 天",
    "description": "基于新生乳鼠（P0–P2）大脑皮层混合胶质培养体系，利用分阶轨道摇床转速与时间窗口差异高效分离上层高折光小胶质细胞、少突胶质前体及底层星形胶质单层。",
    "aliases": [
      "原代星形胶质细胞",
      "原代小胶质细胞",
      "混合胶质培养",
      "摇床纯化",
      "GFAP",
      "Iba1",
      "primary astrocyte",
      "microglia"
    ]
  },
  {
    "id": "hpsc-ipsc-feeder-free-culture",
    "title": "人多能干细胞（hPSC / iPSC）无饲养层传代与定向诱导基础指南",
    "category": "细胞培养",
    "icon": "CircleDot",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "日常换液 15 分钟 / 传代 45 分钟",
    "description": "规范 Matrigel/Vitronectin 冷包被、mTeSR1/E8 每日换液、EDTA/ReLeSR 团块无酶传代原则，以及单细胞解离必加 10 μM Y-27632 ROCK 抑制剂防凋亡底线。",
    "aliases": [
      "hPSC",
      "iPSC",
      "人多能干细胞",
      "无饲养层",
      "mTeSR1",
      "Matrigel",
      "Y-27632",
      "ReLeSR"
    ]
  },
  {
    "id": "spheroid-3d-organoid-culture",
    "title": "3D 肿瘤球与基质胶（Matrigel）类器官穹顶包埋传代指南",
    "category": "细胞培养",
    "icon": "CircleDot",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "接种 1–2 小时 / 传代 1 小时",
    "description": "覆盖超低吸附（ULA）微球/悬滴肿瘤球构建，以及低生长因子基质胶（GFR Matrigel）冰上操胶、37℃ 倒置穹顶成胶与低温回收温和传代核心规程。",
    "aliases": [
      "3D培养",
      "肿瘤球",
      "类器官",
      "Matrigel穹顶",
      "ULA超低吸附",
      "organoid",
      "spheroid",
      "BME dome"
    ]
  },
  {
    "id": "organoid-pdo-coculture",
    "title": "患者来源肿瘤类器官（PDO）药敏筛查与免疫细胞共培养指南",
    "category": "细胞培养",
    "icon": "CircleDot",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "建系 1–3 周 / 药敏与共培养 3–7 天",
    "description": "涵盖实体瘤活检标本冷清洗消化、Wnt3a/R-spondin1/Noggin 生态位因子配置、96/384 孔均一铺板 CellTiter-Glo 3D IC50 药敏及自体 PBMC/CAR-T 免疫杀伤共培养。",
    "aliases": [
      "患者来源类器官",
      "PDO",
      "肿瘤类器官药敏",
      "CellTiter-Glo 3D",
      "PBMC共培养",
      "CAR-T杀伤",
      "IC50",
      "patient-derived organoid"
    ]
  },
  {
    "id": "organ-on-a-chip-teer",
    "title": "器官芯片微流控灌流接种与跨上皮电阻（TEER）屏障评估指南",
    "category": "细胞培养",
    "icon": "Activity",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "准备 1 天 / 成屏障灌流 3–7 天",
    "description": "覆盖 PDMS/微流控芯片通道除气防气泡、双通道 ECM 包被与上皮-内皮共接种、层流剪切力灌流搭建，以及 TEER 电阻计算公式与 FITC-dextran/ZO-1 屏障三重验证。",
    "aliases": [
      "器官芯片",
      "微流控灌流",
      "TEER",
      "跨上皮电阻",
      "FITC-dextran",
      "ZO-1",
      "organ-on-a-chip",
      "shear stress"
    ]
  },
  {
    "id": "hypoxia-ogd-reoxygenation",
    "title": "细胞物理缺氧培养、CoCl₂ 化学模拟缺氧与氧糖剥夺复氧（OGD/R）模型指南",
    "category": "细胞培养",
    "icon": "Activity",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "建模 2–24 小时 / 收样 <60 秒",
    "description": "对比三气培养箱物理低氧（1% O₂）与 CoCl₂ 化学模拟（PHD 抑制）的机制差异与局限，规范缺血再灌注 OGD/R 造模与 HIF-1α 极速冰上裂解防降解操作。",
    "aliases": [
      "缺氧培养",
      "三气培养箱",
      "CoCl2",
      "氯化钴",
      "OGD/R",
      "氧糖剥夺复氧",
      "HIF-1α",
      "hypoxia"
    ]
  },
  {
    "id": "seahorse-xf-ocr-ecar",
    "title": "Seahorse XF 细胞能量代谢（线粒体压力 OCR 与糖酵解 ECAR）实测指南",
    "category": "细胞代谢",
    "icon": "Activity",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "高级",
    "duration": "前日水化过夜 + 实测 2–3 小时",
    "description": "标准 Agilent Seahorse XF 线粒体压力测试与糖酵解评估全流程，严控无 CO₂ 培养箱过夜水化、无缓冲检测液 pH 7.40 校准、FCCP 浓度预滴定及终点逐孔定量归一化。",
    "aliases": [
      "Seahorse",
      "OCR",
      "ECAR",
      "线粒体压力测试",
      "Mito Stress Test",
      "糖酵解压力",
      "FCCP",
      "能量代谢"
    ]
  },
  {
    "id": "autophagy-flux-assay",
    "title": "细胞自噬流检测（LC3B-II 溶酶体阻断与 mRFP-GFP-LC3 双标追踪）实验指南",
    "category": "细胞代谢",
    "icon": "Activity",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "中级",
    "duration": "WB 2 天 / 双标成像 2–3 天",
    "description": "阐明单纯静态 LC3B-II 升高无法区分自噬激活与溶酶体降解阻滞的原理，规范 Bafilomycin A1/氯喹钳制对照、0.22 μm PVDF 膜转印及 mRFP-GFP-LC3 酸淬灭双标判读。",
    "aliases": [
      "自噬流",
      "LC3B-II",
      "p62",
      "SQSTM1",
      "Bafilomycin A1",
      "氯喹",
      "mRFP-GFP-LC3",
      "autophagy flux"
    ]
  },
  {
    "id": "mitochondrial-membrane-potential-ros",
    "title": "线粒体膜电位（JC-1 / TMRE）与胞内 / 线粒体活性氧（DCFH-DA / MitoSOX）检测指南",
    "category": "细胞代谢",
    "icon": "Activity",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "中级",
    "duration": "1.5–2 小时",
    "description": "规范 CCCP 阳性去极化对照设置、JC-1 红绿比值与多色流式 TMRE/TMRM 优选逻辑，以及 DCFH-DA 洗涤去本底与 MitoSOX ≤5 μM 短时加载防入核假象要点。",
    "aliases": [
      "线粒体膜电位",
      "JC-1",
      "TMRE",
      "TMRM",
      "ROS检测",
      "DCFH-DA",
      "MitoSOX",
      "CCCP"
    ]
  },
  {
    "id": "ferroptosis-lipid-peroxidation",
    "title": "铁死亡鉴定（BODIPY 581/591 C11 脂质过氧化、GSH/MDA 与铁死亡抑制剂挽救）实验指南",
    "category": "细胞代谢",
    "icon": "Droplets",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "高级",
    "duration": "诱发挽救 6–24 小时 / 检测 2–4 小时",
    "description": "建立铁死亡「抑制剂特异性挽救组合面板 + BODIPY 581/591 C11 脂质过氧化红转绿谱移 + GSH/GSSG、MDA 与 GPX4/SLC7A11 标志物」三位一体金标准鉴定体系。",
    "aliases": [
      "铁死亡",
      "脂质过氧化",
      "BODIPY C11",
      "Ferrostatin-1",
      "Liproxstatin-1",
      "RSL3",
      "Erastin",
      "GPX4"
    ]
  },
  {
    "id": "colony-formation-soft-agar",
    "title": "平板克隆形成与软琼脂锚定非依赖性生长实验指南",
    "category": "细胞代谢",
    "icon": "BarChart3",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "中级",
    "duration": "平板 10–14 天 / 软琼脂 2–4 周",
    "description": "规范单细胞分散稀释、十字摇匀防旋涡聚堆及 >50 细胞标准克隆染色计数；明确软琼脂双层体系（0.6% 底层 + 0.35% 顶层）40–42℃ 混细胞温控红线。",
    "aliases": [
      "克隆形成",
      "平板克隆",
      "软琼脂克隆",
      "锚定非依赖性生长",
      "结晶紫染色",
      "colony formation",
      "soft agar"
    ]
  },
  {
    "id": "cellular-senescence-sa-beta-gal",
    "title": "细胞衰老相关 β-半乳糖苷酶（SA-β-gal，pH 6.0）染色鉴定指南",
    "category": "细胞代谢",
    "icon": "Microscope",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "中级",
    "duration": "染色准备 30 分钟 / 显色过夜 12–16 小时",
    "description": "聚焦 SA-β-gal 假阳性与假阴性两大死穴：短时 5–10 分钟温和固定防酶失活、严格校准 pH 6.00 染色液、干式无 CO₂ 封口孵育防酸化及 p16/p21/γH2AX 联检。",
    "aliases": [
      "细胞衰老",
      "SA-β-gal",
      "β-半乳糖苷酶染色",
      "X-Gal",
      "pH 6.0",
      "p16INK4a",
      "p21",
      "cellular senescence"
    ]
  },
  {
    "id": "rodent-dosing-routes",
    "title": "大小鼠常用给药技术（腹腔 IP、尾静脉 IV、灌胃 PO 与皮下 SC）操作规程",
    "category": "动物与模式生物",
    "icon": "FlaskConical",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "基础",
    "duration": "0.5–1小时/批",
    "description": "涵盖实验大小鼠腹腔注射（IP）、尾静脉注射（IV）、经口灌胃（PO）及皮下注射（SC）的保定姿势、推荐给药容积上限、难溶小分子助溶顺序与福利规范，适用于药效评价与毒理预实验。",
    "aliases": [
      "大小鼠给药",
      "腹腔注射",
      "尾静脉注射",
      "灌胃",
      "皮下注射",
      "IP IV PO SC dosing",
      "rodent gavage",
      "oral gavage mouse"
    ]
  },
  {
    "id": "rodent-blood-collection-processing",
    "title": "实验小鼠采血技术与血清 / 抗凝血浆标准制备指南",
    "category": "动物与模式生物",
    "icon": "Droplets",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "基础",
    "duration": "1–2小时",
    "description": "系统规范小鼠连续微量采血（颌下静脉丛、隐静脉、剪尾）与终末期深麻心脏采血操作，并详解血清与 EDTA-K2、枸橼酸钠、肝素三种抗凝血浆的离心参数及下游检测禁忌。",
    "aliases": [
      "小鼠采血",
      "颌下静脉采血",
      "心脏采血",
      "血清制备",
      "抗凝血浆",
      "EDTA plasma",
      "mouse blood collection",
      "cardiac puncture"
    ]
  },
  {
    "id": "rodent-anesthesia-transcardial-perfusion",
    "title": "小鼠麻醉镇痛与经心灌注固定（PBS 冲血 / 4% PFA 灌注取脑及脏器）实验指南",
    "category": "动物与模式生物",
    "icon": "Activity",
    "iconColor": "text-red-600",
    "bgColor": "bg-red-50",
    "difficulty": "中级",
    "duration": "1–2小时/批（含后固定 12–24 小时）",
    "description": "规范小鼠异氟醚吸入或获批注射麻醉的手术深度核查流程，以及左心室经心灌注冰预冷 PBS 冲血与 4% PFA 固定、脑组织后固定和蔗糖梯度脱水保护标准步骤，保障免疫荧光与冰冻切片形态。",
    "aliases": [
      "经心灌注",
      "心脏灌注固定",
      "4% PFA灌注",
      "取脑脱水",
      "蔗糖沉底",
      "transcardial perfusion",
      "PFA perfusion mouse",
      "sucrose cryoprotection"
    ]
  },
  {
    "id": "rodent-tumor-xenograft-syngeneic",
    "title": "小鼠皮下荷瘤（CDX / 同源肿瘤）接种、游标卡尺量瘤与终点采样指南",
    "category": "动物与模式生物",
    "icon": "CircleDot",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "中级",
    "duration": "2–4周（单次接种约 1 小时）",
    "description": "涵盖同源移植瘤（C57BL/6、BALB/c）与人源细胞系移植瘤（BALB/c Nude、NSG）皮下接种的细胞质控、基质胶预冷操作、随机分组阈值、游标卡尺体积公式及人道终点规范。",
    "aliases": [
      "皮下荷瘤",
      "CDX模型",
      "同源肿瘤接种",
      "游标卡尺量瘤",
      "肿瘤体积公式",
      "subcutaneous xenograft",
      "syngeneic tumor model",
      "Matrigel injection"
    ]
  },
  {
    "id": "mouse-metabolic-hfd-stz-gtt-itt",
    "title": "高脂饮食（HFD）联合低剂量 STZ 糖尿病代谢造模及糖耐量 / 胰岛素耐量（GTT / ITT）指南",
    "category": "动物与模式生物",
    "icon": "BarChart3",
    "iconColor": "text-orange-600",
    "bgColor": "bg-orange-50",
    "difficulty": "中级",
    "duration": "8–16周（单次 GTT/ITT 约 3 小时）",
    "description": "指导 60% kcal 高脂饮食联合链脲佐菌素（STZ）诱导 2 型糖尿病样代谢小鼠模型，以及规范开展腹腔/口服糖耐量测试（IPGTT / OGTT）与胰岛素耐量测试（ITT）和重度低血糖急救。",
    "aliases": [
      "高脂饮食造模",
      "STZ糖尿病模型",
      "糖耐量测试",
      "胰岛素耐量测试",
      "HFD STZ GTT ITT",
      "IPGTT OGTT",
      "glucose tolerance test mouse"
    ]
  },
  {
    "id": "mouse-dss-colitis-model",
    "title": "DSS 诱导小鼠急慢性结肠炎造模与疾病活动指数（DAI）评估指南",
    "category": "动物与模式生物",
    "icon": "Activity",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "基础",
    "duration": "7–14天",
    "description": "规范硫酸葡聚糖钠（DSS）诱导小鼠急性及循环慢性结肠炎模型的分子量选型、现配换液频次、每日 DAI 综合评分细则，以及无拉伸结肠测长与 Swiss-roll（瑞士卷）切片固定流程。",
    "aliases": [
      "DSS结肠炎",
      "炎症性肠病造模",
      "DAI评分",
      "瑞士卷固定",
      "IBD模型",
      "DSS colitis mouse",
      "Swiss roll colon",
      "disease activity index"
    ]
  },
  {
    "id": "mouse-sepsis-lung-injury-balf",
    "title": "小鼠急性炎症模型（LPS 内毒素血症 / CLP 盲肠结扎穿孔）与肺泡灌洗液（BALF）采集指南",
    "category": "动物与模式生物",
    "icon": "Droplets",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "高级",
    "duration": "1–3天（采样约 2 小时）",
    "description": "系统涵盖 LPS 急性内毒素血症/肺损伤与 CLP 盲肠结扎穿孔脓毒症模型的严重度控制、术后复苏，以及气管插管冰冷 DPBS/EDTA 肺泡灌洗液（BALF）标准化回收、蛋白渗漏与中性粒细胞计数。",
    "aliases": [
      "LPS内毒素血症",
      "CLP脓毒症",
      "肺泡灌洗液",
      "BALF采集",
      "急性肺损伤",
      "cecal ligation and puncture",
      "BALF lavage mouse",
      "sepsis ALI model"
    ]
  },
  {
    "id": "mouse-stereotaxic-brain-injection",
    "title": "小鼠脑立体定位注射（AAV 病毒递送、光纤 / 套管埋置）手术指南",
    "category": "动物与模式生物",
    "icon": "Brain",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "高级",
    "duration": "1.5–2.5小时/只（表达 2–4 周）",
    "description": "涵盖小鼠脑立体定位仪耳棒/门齿棒调平（Bregma 与 Lambda 高度差 ≤ 0.05 mm）、微钻开颅防出血、玻璃微电极慢速 AAV 递送及注毕停针防反流规范，并附光纤/套管固定与事后针道验证要点。",
    "aliases": [
      "脑立体定位注射",
      "AAV脑注射",
      "光纤埋置",
      "套管埋置",
      "Bregma调平",
      "stereotaxic injection mouse",
      "viral microinjection brain",
      "fiber photometry implant"
    ]
  },
  {
    "id": "rodent-behavioral-oft-epm-mwm",
    "title": "小鼠经典神经行为学测试（旷场 OFT、高架十字迷宫 EPM 与 Morris 水迷宫）规范指南",
    "category": "动物与模式生物",
    "icon": "Brain",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "中级",
    "duration": "7–10天",
    "description": "涵盖旷场（OFT）、高架十字迷宫（EPM）及 Morris 水迷宫（MWM）的测试室适应、均匀间接照明、从低应激到高应激的排序逻辑、酒精除味规范及水迷宫水温复温防失温流程。",
    "aliases": [
      "旷场实验",
      "高架十字迷宫",
      "Morris水迷宫",
      "小鼠行为学",
      "OFT EPM MWM",
      "open field test",
      "elevated plus maze",
      "Morris water maze"
    ]
  },
  {
    "id": "zebrafish-embryo-microinjection",
    "title": "斑马鱼胚胎收集、E3 培养与一细胞期显微注射（mRNA / Morpholino / RNP）实验指南",
    "category": "动物与模式生物",
    "icon": "Microscope",
    "iconColor": "text-cyan-600",
    "bgColor": "bg-cyan-50",
    "difficulty": "高级",
    "duration": "2–4小时（培养观察 1–5 天）",
    "description": "规范斑马鱼前夜配对隔板设置、清晨收卵 E3 缓冲培养、测微尺液滴标定（0.5–2 nL）、一细胞期卵黄/胚盘精准显微注射流程，以及死卵剔除与色素抑制剂 PTU 添加时机控制。",
    "aliases": [
      "斑马鱼显微注射",
      "斑马鱼收卵",
      "E3胚胎培养基",
      "一细胞期注射",
      "Morpholino注射",
      "zebrafish microinjection",
      "CRISPR RNP zebrafish",
      "embryo E3 medium"
    ]
  },
  {
    "id": "zebrafish-larval-drug-imaging",
    "title": "斑马鱼幼鱼高通量小分子化合物筛选与活体荧光成像指南",
    "category": "动物与模式生物",
    "icon": "Microscope",
    "iconColor": "text-sky-600",
    "bgColor": "bg-sky-50",
    "difficulty": "中级",
    "duration": "1–3天",
    "description": "指导斑马鱼胚胎/幼鱼手工或 Pronase 脱卵膜、96 孔板 E3 体系小分子暴露（严格匹配 DMSO 溶剂对照 ≤ 0.1%–0.5%）、缓冲型三卡因可逆麻醉及低温低熔点琼脂糖活体荧光成像固定流程。",
    "aliases": [
      "斑马鱼药筛",
      "斑马鱼活体成像",
      "三卡因麻醉",
      "脱卵膜",
      "低熔点琼脂糖包埋",
      "zebrafish drug screening",
      "MS-222 tricaine",
      "live confocal zebrafish"
    ]
  },
  {
    "id": "drosophila-crosses-virgin-collection",
    "title": "果蝇饲养、处女蝇收集与 GAL4/UAS 二元条件遗传杂交实验指南",
    "category": "动物与模式生物",
    "icon": "Dna",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "基础",
    "duration": "10–14天/世代",
    "description": "系统掌握黑腹果蝇恒温恒湿饲养、基于羽化时间窗与胎粪斑核查的处女蝇收集法、平衡染色体（CyO、TM3 Sb、FM7）筛选标记及 GAL4/UAS 温度依赖性二元条件表达杂交策略。",
    "aliases": [
      "果蝇杂交",
      "处女蝇收集",
      "GAL4/UAS系统",
      "平衡染色体",
      "CyO TM3 FM7",
      "Drosophila virgin collection",
      "GAL80ts",
      "fly genetics cross"
    ]
  },
  {
    "id": "drosophila-brain-gut-wholemount-if",
    "title": "果蝇成虫脑与中肠显微解剖及全组织免疫荧光（Whole-Mount IF）实验指南",
    "category": "动物与模式生物",
    "icon": "Brain",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "高级",
    "duration": "3–5天",
    "description": "详述果蝇成虫脑与中肠无损显微解剖（酒精破表皮张力、HL3/PBS 解剖去除气囊气管）、长时程深度通透免疫荧光孵育及盖玻片桥架（Spacer bridge）立体封片防压扁技术。",
    "aliases": [
      "果蝇脑解剖",
      "果蝇中肠解剖",
      "全组织免疫荧光",
      "桥架封片",
      "Whole-mount IF Drosophila",
      "adult fly brain dissection",
      "gut dissection Drosophila",
      "spacer bridge mounting"
    ]
  },
  {
    "id": "plant-protoplast-peg-transformation",
    "title": "拟南芥与本氏烟草叶肉原生质体酶解分离及 PEG-Ca²⁺ 介导瞬时转化指南",
    "category": "植物生物学",
    "icon": "CircleDot",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "中级",
    "duration": "4–6小时（孵育 12–16 小时）",
    "description": "详述未抽薹健康拟南芥/本氏烟草叶片的胶带剥皮法或精细切丝法酶解制备原生质体（蛋白酶热失活预处理、渗透压保护与冰上复苏），以及新鲜 40% PEG4000-Ca²⁺ 高效瞬时转化操作。",
    "aliases": [
      "植物原生质体",
      "原生质体转化",
      "PEG-Ca2+转化",
      "纤维素酶解",
      "胶带剥皮法",
      "Arabidopsis protoplast",
      "PEG transformation",
      "subcellular localization plant"
    ]
  },
  {
    "id": "agrobacterium-infiltration-floral-dip",
    "title": "农杆菌介导本氏烟草叶片瞬时注射表达与拟南芥蘸花法（Floral Dip）稳定遗传转化指南",
    "category": "植物生物学",
    "icon": "FlaskConical",
    "iconColor": "text-green-600",
    "bgColor": "bg-green-50",
    "difficulty": "中级",
    "duration": "2–4天（蘸花至收种约 4–6 周）",
    "description": "系统覆盖根癌农杆菌（GV3101）严格 28℃ 抗性培养与乙酰丁香酮（AS）诱导，本氏烟草无针头背叶瞬时注射（联用 P19 抑制基因沉默），以及拟南芥蘸花法 Silwet L-77 精准配比与 T1 抗性筛选流程。",
    "aliases": [
      "烟草瞬时表达",
      "农杆菌注射",
      "拟南芥蘸花法",
      "Floral Dip",
      "GV3101培养",
      "agroinfiltration Nicotiana benthamiana",
      "P19 silencing suppressor",
      "Silwet L-77"
    ]
  },
  {
    "id": "plant-bifc-split-luc-interaction",
    "title": "植物蛋白互作活体验证（双分子荧光互补 BiFC 与荧光素酶互补成像 LCI）实验指南",
    "category": "植物生物学",
    "icon": "Microscope",
    "iconColor": "text-lime-600",
    "bgColor": "bg-lime-50",
    "difficulty": "中级",
    "duration": "3–4天",
    "description": "涵盖本氏烟草叶片中 BiFC（nYFP/cYFP）与 LCI（nLUC/cLUC）融合方向设计、同叶四象限严谨阴性对照布局、荧光素喷涂暗适应去叶绿素自发延迟发光及 WB 表达量验证规范。",
    "aliases": [
      "双分子荧光互补",
      "荧光素酶互补成像",
      "植物蛋白互作",
      "BiFC实验",
      "LCI实验",
      "split luciferase plant",
      "bimolecular fluorescence complementation",
      "D-luciferin imaging"
    ]
  },
  {
    "id": "plant-ctab-dna-polysaccharide-rna",
    "title": "高多糖多酚植物组织基因组 DNA（CTAB 法）与高质量总 RNA 提取指南",
    "category": "植物生物学",
    "icon": "Dna",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "基础",
    "duration": "2–3小时",
    "description": "详述富含多糖与多酚类次生代谢物植物组织的液氮防融研磨、2% CTAB/1.4 M NaCl/PVP-40 经典防褐变与防共沉淀裂解体系、氯仿-异戊醇抽提，以及高盐异丙醇除多糖与 RNase-free LiCl 选择性沉淀总 RNA。",
    "aliases": [
      "CTAB法提DNA",
      "植物总RNA提取",
      "多糖多酚植物提取",
      "LiCl沉淀RNA",
      "PVP-40防褐变",
      "plant CTAB DNA extraction",
      "LiCl RNA precipitation",
      "polysaccharide polyphenol plant"
    ]
  },
  {
    "id": "plant-chlorophyll-fluorescence-ros",
    "title": "植物叶绿素荧光参数（Fv/Fm）测定与叶片活性氧（DAB / NBT）原位组织染色指南",
    "category": "植物生物学",
    "icon": "BarChart3",
    "iconColor": "text-green-600",
    "bgColor": "bg-green-50",
    "difficulty": "基础",
    "duration": "2–4小时（含暗适应与脱色）",
    "description": "规范调制叶绿素荧光仪（PAM）20–30 分钟暗适应及 Fv/Fm、ΦPSII、NPQ 快速光响应测定，并详述 DAB（检测 H2O2 褐色沉淀）与 NBT（检测 O2•- 蓝色甲臜）真空避光渗入及 95% 乙醇沸水脱色拍照全流程。",
    "aliases": [
      "叶绿素荧光参数",
      "Fv/Fm测定",
      "DAB染色",
      "NBT染色",
      "植物活性氧原位染色",
      "chlorophyll fluorescence Fv/Fm",
      "DAB NBT staining plant",
      "ROS leaf staining"
    ]
  },
  {
    "id": "aav-packaging-purification-titer",
    "title": "重组腺相关病毒（rAAV）三质粒包装、碘克沙醇梯度超离纯化与 ITR qPCR 滴度测定指南",
    "category": "病毒与递送",
    "icon": "Droplets",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "高级",
    "duration": "4-5天",
    "description": "基于 HEK293T 三质粒瞬转（pAAV-ITR、pRepCap、pHelper）制备高纯度重组腺相关病毒（rAAV），涵盖 ITR 完整性校验、碘克沙醇不连续梯度超离富集实心颗粒、Pluronic F-68 换液防吸附及 DNase I 预处理 ITR qPCR 基因组滴度（vg/mL）定量。",
    "aliases": [
      "rAAV包装",
      "AAV三质粒转染",
      "碘克沙醇梯度超离",
      "AAV滴度测定",
      "ITR qPCR",
      "iodixanol ultracentrifugation",
      "adeno-associated virus"
    ]
  },
  {
    "id": "adenovirus-ad5-packaging-tcid50",
    "title": "重组腺病毒（Ad5）包装扩增、氯化铯 / 层析纯化与 TCID50 感染滴度测定指南",
    "category": "病毒与递送",
    "icon": "CircleDot",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "高级",
    "duration": "14-21天",
    "description": "基于 AdEasy 系统与 E1 互补 HEK293A 细胞株进行复制缺陷型 5 型腺病毒（Ad5）线性化包装、噬斑彗星状 CPE 逐级扩增、氯化铯（CsCl）双密度梯度或阴离子交换纯化，以及 96 孔板 10 天 CPE 法 TCID50 与 PFU/mL 感染滴度换算。",
    "aliases": [
      "腺病毒包装",
      "Ad5扩增",
      "AdEasy线性化",
      "PacI酶切",
      "CsCl梯度纯化",
      "TCID50滴度",
      "adenovirus packaging"
    ]
  },
  {
    "id": "lentivirus-concentration-functional-titer",
    "title": "慢病毒超速离心 / PEG8000 浓缩与流式 / qPCR 功能滴度（TU/mL）精准测定指南",
    "category": "病毒与递送",
    "icon": "Droplets",
    "iconColor": "text-blue-600",
    "bgColor": "bg-blue-50",
    "difficulty": "中级",
    "duration": "5-7天",
    "description": "涵盖二代（psPAX2）与三代（pMDLg/pRRE + pRSV-Rev）VSV-G 假型慢病毒 BSL-2 包装、0.45 μm PES 滤膜低剪切过滤、PEG8000 沉淀与 20% 蔗糖垫超离浓缩，以及基于泊松分布单命中区间的流式荧光 / 整合基因组 WPRE qPCR 功能滴度（TU/mL）测定。",
    "aliases": [
      "慢病毒浓缩",
      "慢病毒滴度",
      "TU/mL",
      "PEG8000沉淀",
      "蔗糖垫超离",
      "WPRE qPCR",
      "lentivirus functional titer"
    ]
  },
  {
    "id": "lnp-mrna-encapsulation-qc",
    "title": "脂质纳米颗粒（LNP）微流控包封 mRNA、超滤换液与粒径 / RiboGreen 包封率质控指南",
    "category": "病毒与递送",
    "icon": "CircleDot",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "高级",
    "duration": "1-2天",
    "description": "涵盖四组分脂质乙醇相与 pH 4.0 柠檬酸/醋酸水相 mRNA 的微流控快速混合包封、100 kDa 超滤/透析快速中和换液与冻存保护、动态光散射（DLS）Z-avg 粒径与 PDI 表征，以及 Quant-iT RiboGreen ± Triton X-100 裂解包封率（EE%）精确质控流程。",
    "aliases": [
      "LNP包封",
      "mRNA-LNP制备",
      "微流控合成LNP",
      "RiboGreen包封率",
      "DLS粒径PDI",
      "lipid nanoparticle encapsulation",
      "EE%"
    ]
  },
  {
    "id": "ivt-modified-mrna-synthesis",
    "title": "体外转录（IVT）修饰 mRNA 合成、共转录加帽、DNase 消化与双链 RNA（dsRNA）纯化质控指南",
    "category": "病毒与递送",
    "icon": "Dna",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "高级",
    "duration": "1-2天",
    "description": "系统阐述无 DNA 模板污染、低免疫原性修饰 mRNA 的体外转录全流程：包含无 3′ 突出端线性化模板制备、T7 聚合酶联合 CleanCap AG 共转录 Cap1 加帽与 N1-甲基假尿苷（m1ΨTP）完全替代 UTP、Turbo DNase 降解模板、纤维素层析/RP-HPLC 去除 dsRNA 副产物及 J2 点杂交与毛细管电泳完整性验证。",
    "aliases": [
      "IVT mRNA合成",
      "体外转录",
      "CleanCap AG",
      "m1ΨTP修饰",
      "dsRNA去除",
      "J2 dot blot",
      "in vitro transcription"
    ]
  },
  {
    "id": "pseudovirus-neutralization-pvnt50",
    "title": "假病毒包装与血清中和抗体效价测定（pVNT50）实验指南",
    "category": "病毒与递送",
    "icon": "FlaskConical",
    "iconColor": "text-sky-600",
    "bgColor": "bg-sky-50",
    "difficulty": "中级",
    "duration": "3-4天",
    "description": "利用 VSV-ΔG-Luc/GFP 或 HIV-1 ΔEnv-Luc 单轮复制缺陷型假病毒骨架展示目标病毒包膜糖蛋白（如 Spike、GP、HA），在常规 BSL-2 条件下安全高效地进行血清热灭活、梯度中和孵育、48 小时荧光素酶读值与四参数逻辑斯蒂（4PL）回归计算中和抗体 ID50 / pVNT50。",
    "aliases": [
      "假病毒中和试验",
      "pVNT50",
      "ID50中和效价",
      "VSV假病毒",
      "HIV假病毒",
      "pseudovirus neutralization assay"
    ]
  },
  {
    "id": "spr-biacore-kinetics",
    "title": "表面等离子共振（SPR / Biacore）芯片偶联与蛋白-小分子结合动力学（ka / kd / KD）测定指南",
    "category": "蛋白研究",
    "icon": "Activity",
    "iconColor": "text-blue-600",
    "bgColor": "bg-blue-50",
    "difficulty": "高级",
    "duration": "1-2天",
    "description": "涵盖 CM5 芯片氨基偶联 pH Scouting 与低密度 Rmax 控量、His 捕获 / SA 链霉亲和素定向固定、小分子 DMSO 溶剂校正与缓冲液透析匹配、双参比扣除（参比通道 + 多轮缓冲液空白）及 1:1 Langmuir 全局动力学拟合（ka、kd、KD 与 Chi²/U-value 质量判定）。",
    "aliases": [
      "SPR动力学",
      "Biacore",
      "CM5氨基偶联",
      "DMSO溶剂校正",
      "双参比扣除",
      "表面等离子共振",
      "surface plasmon resonance"
    ]
  },
  {
    "id": "bli-octet-kinetics",
    "title": "生物膜干涉技术（BLI / Octet）无标记亲和力动力学测定与表位竞争分箱（Epitope Binning）指南",
    "category": "蛋白研究",
    "icon": "Activity",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "中级",
    "duration": "4-8小时",
    "description": "基于 Octet 生物膜干涉平台进行无标记蛋白-抗体/抗原实时亲和力动力学测量与高通量表位竞争分箱（Epitope Binning），完整覆盖传感器预湿润、1× 动力学缓冲液封闭非特异吸附、96/384 孔板排布、同孔解离基线匹配与 In-tandem / Classical Sandwich 竞争矩阵验证。",
    "aliases": [
      "BLI动力学",
      "Octet亲和力",
      "表位分箱",
      "Epitope Binning",
      "生物膜干涉",
      "AHC传感器",
      "biolayer interferometry"
    ]
  },
  {
    "id": "protac-molecular-glue-degradation",
    "title": "靶向蛋白降解（PROTAC / 分子胶）DC50 / Dmax 评价、钩状效应与蛋白酶体挽救验证指南",
    "category": "蛋白研究",
    "icon": "FlaskConical",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "高级",
    "duration": "2-4天",
    "description": "系统建立双功能降解剂 PROTAC 与单价分子胶（Molecular Glue）的规范化胞内活性及机制验证流程，涵盖 8–10 点宽浓度剂量响应（0.1 nM–30 μM）与时间梯度、DC50/Dmax 及高浓度钩状效应（Hook Effect）辨识、qRT-PCR 转录水平排查，以及蛋白酶体/CRL 泛素化通路与 E3 配体竞争挽救对照。",
    "aliases": [
      "PROTAC降解评价",
      "分子胶筛选",
      "DC50 Dmax",
      "钩状效应",
      "Hook Effect",
      "MG132 MLN4924挽救",
      "targeted protein degradation"
    ]
  },
  {
    "id": "cryo-em-sample-prep-vitrification",
    "title": "单颗粒冷冻电镜（Cryo-EM）负染初筛与玻化冷冻制样（Vitrification）实验指南",
    "category": "蛋白研究",
    "icon": "Microscope",
    "iconColor": "text-cyan-600",
    "bgColor": "bg-cyan-50",
    "difficulty": "高级",
    "duration": "1-2天",
    "description": "涵盖单颗粒冷冻电镜制样前 SEC 新鲜单分散峰质控（严禁甘油/蔗糖/高 CMC 游离去垢剂）、0.01–0.05 mg/mL 乙酸铀/甲酸铀负染电镜初筛、Quantifoil/UltrAuFoil 载网辉光放电亲水处理，以及 Vitrobot Mark IV 在 4℃ 100% 湿度下优化 blot force/time 后投入液氮冷却液态乙烷实现无晶冰玻化冷冻（Vitrification）。",
    "aliases": [
      "冷冻电镜制样",
      "Cryo-EM",
      "玻化冷冻",
      "Vitrobot Mark IV",
      "负染初筛",
      "液态乙烷",
      "vitrification"
    ]
  },
  {
    "id": "sec-protein-oligomer-qc",
    "title": "分子排阻色谱（SEC / 凝胶过滤）评估重组蛋白寡聚态均一性与聚集体质控指南",
    "category": "蛋白研究",
    "icon": "BarChart3",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "中级",
    "duration": "4-6小时",
    "description": "利用 Superdex 75、Superdex 200 与 Superose 6 等凝胶过滤色谱柱按流体动力学半径无变性分离重组蛋白，涵盖柱填料分子量匹配选择、流动相 0.22 μm 过滤脱气与样品 20,000 × g 预离心护柱、≤1%–2% 柱床体积分析上样、蓝色葡聚糖死体积 V0 界定可溶聚集体及 Kav-log(MW) 标准曲线估算寡聚态。",
    "aliases": [
      "SEC凝胶过滤",
      "分子排阻色谱",
      "蛋白寡聚态质控",
      "Superdex 200",
      "Kav标曲",
      "聚集体检测",
      "size exclusion chromatography"
    ]
  },
  {
    "id": "cetsa-thermal-shift-assay",
    "title": "细胞热转变分析（CETSA）验证药物-靶蛋白胞内直接结合实验指南",
    "category": "蛋白研究",
    "icon": "Activity",
    "iconColor": "text-orange-600",
    "bgColor": "bg-orange-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "无需给小分子或靶蛋白做任何化学标记，直接利用活细胞或细胞裂解液内药物结合引起的靶蛋白热稳定性偏移（ΔTm）验证真实直接靶标结合；完整涵盖短时 1–2 小时孵育规避转录混淆、PCR 梯度热冲击与液氮速冻、无去垢剂反复冻融防重溶及等温剂量响应曲线（ITDRF）。",
    "aliases": [
      "CETSA",
      "细胞热转变分析",
      "靶点结合验证",
      "热稳定性偏移",
      "ΔTm",
      "ITDRF",
      "cellular thermal shift assay"
    ]
  },
  {
    "id": "turboid-proximity-labeling",
    "title": "邻近标记技术（TurboID / BioID）捕获活细胞弱瞬时互作蛋白组与链霉亲和素富集指南",
    "category": "蛋白研究",
    "icon": "Brain",
    "iconColor": "text-fuchsia-600",
    "bgColor": "bg-fuchsia-50",
    "difficulty": "高级",
    "duration": "2-3天",
    "description": "利用高催化效率邻近生物素连接酶 TurboID 在活细胞内共价标记约 10 nm 半径内的弱结合或瞬时互作蛋白组，重点阐述亚细胞区室匹配对照设置、培养基内源生物素排查（RPMI-1640 含生物素 vs DMEM 不含）、10–30 分钟短脉冲标记、去游离生物素防磁珠饱和及高严苛度 RIPA/2% SDS/8 M 尿素洗涤与磁珠原位酶切质谱分析。",
    "aliases": [
      "TurboID",
      "BioID邻近标记",
      "链霉亲和素富集",
      "弱瞬时互作",
      "proximity labeling",
      "on-bead trypsin digest",
      "interactome"
    ]
  },
  {
    "id": "gst-pulldown-direct-interaction",
    "title": "GST Pull-down 体外重组蛋白直接物理互作验证实验指南",
    "category": "蛋白研究",
    "icon": "Brain",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "清晰界定 Co-IP（细胞内复合物间接关联）与体外纯化蛋白 GST Pull-down（排除真核桥接因子证明直接物理结合）的证据层级区别；涵盖 GST 空标签等摩尔阴性对照设置、谷胱甘肽琼脂糖珠平衡结合、严苛高盐去垢剂洗涤、还原型谷胱甘肽竞争洗脱及丽春红/考马斯亮蓝载量核验与 WB 检出。",
    "aliases": [
      "GST Pull-down",
      "直接互作验证",
      "谷胱甘肽琼脂糖珠",
      "体外蛋白结合",
      "GST标签下拉",
      "direct protein interaction"
    ]
  },
  {
    "id": "ecoli-recombinant-protein-ni-nta",
    "title": "大肠杆菌重组蛋白 IPTG 低温诱导表达、超声破菌与 Ni-NTA 咪唑梯度亲和纯化指南",
    "category": "蛋白研究",
    "icon": "FlaskConical",
    "iconColor": "text-green-600",
    "bgColor": "bg-green-50",
    "difficulty": "中级",
    "duration": "3-4天",
    "description": "系统覆盖 His 标签重组蛋白在 BL21(DE3) / Rosetta(DE3) 中的稀有密码子适配转化、OD600 0.6–0.8 对数期降温至 16–18℃ 过夜低 IPTG 可溶表达（避免 37℃ 包涵体）、冰浴脉冲超声破菌（严禁 EDTA 与高浓度 DTT 防剥离还原 Ni²⁺）及 30–50 mM 洗杂到 250–300 mM 咪唑洗脱与即时透析脱咪唑防沉淀。",
    "aliases": [
      "大肠杆菌蛋白表达",
      "Ni-NTA纯化",
      "IPTG低温诱导",
      "His标签纯化",
      "超声破菌",
      "咪唑梯度洗脱",
      "recombinant protein purification"
    ]
  },
  {
    "id": "phospho-western-blot",
    "title": "磷酸化蛋白 Western Blot 专项优化（磷酸酶抑制、BSA 封闭与先磷酸化后总蛋白剥离）实验指南",
    "category": "蛋白检测",
    "icon": "Activity",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "中级",
    "duration": "2-3天",
    "description": "针对低丰度且极易去磷酸化的磷酸化修饰蛋白（p-Protein）建立专项 Western Blot 优化流程：包含冰上现加双抑制剂（蛋白酶 + 覆盖 Ser/Thr 与 Tyr 的广谱磷酸酶抑制剂混合物）、严禁 PBS/PBST 与脱脂奶粉而强制选用 1× TBST + 5% BSA 封闭稀释抗体、先孵育磷酸化抗体再温和剥离重探总蛋白，以及 λ-PPase 磷酸酶特异性验证策略。",
    "aliases": [
      "磷酸化WB",
      "phospho Western Blot",
      "BSA封闭",
      "磷酸酶抑制剂",
      "Na3VO4",
      "λ-PPase验证",
      "strip and reprobe"
    ]
  },
  {
    "id": "nuclear-cytoplasmic-fractionation",
    "title": "细胞核蛋白与胞浆蛋白分级提取及双内参交叉污染质控指南",
    "category": "蛋白检测",
    "icon": "Brain",
    "iconColor": "text-slate-600",
    "bgColor": "bg-slate-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "利用低渗缓冲液 A 冰上溶胀结合精确滴定低浓度 NP-40（0.1%–0.5%）温和破质膜而不破核膜提取胞浆组分，并经两次低渗洗涤彻底除净核沉淀表面残留胞浆液滴后以高渗 400 mM NaCl / RIPA-超声释放核蛋白；强制规定在同一张 Western Blot 上以双跨区室内参（Lamin B1/Histone H3 与 α-Tubulin/GAPDH）严格验证无交叉污染。",
    "aliases": [
      "核质分离",
      "细胞核蛋白提取",
      "胞浆蛋白提取",
      "低渗裂解NP-40",
      "双内参质控",
      "Lamin B1 Tubulin",
      "nuclear cytoplasmic fractionation"
    ]
  },
  {
    "id": "native-page-blue-native",
    "title": "非变性聚丙烯酰胺凝胶电泳（Native-PAGE / Blue Native-PAGE）分析天然蛋白复合物指南",
    "category": "蛋白检测",
    "icon": "BarChart3",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "高级",
    "duration": "2天",
    "description": "系统区分透明非变性电泳（Clear Native-PAGE，依赖自身净电荷与等电点 pI 迁移）与蓝非变性电泳（Blue Native-PAGE，借由考马斯亮蓝 G-250 赋予统一负电荷），严格排除 SDS、还原剂与煮沸变性；涵盖 Digitonin / DDM 温和溶膜与 1:4–1:8 去垢剂-染料配比、4℃ 冷室低压慢跑、PVDF 转膜后 8% 乙酸固定及甲醇脱蓝再免疫印迹。",
    "aliases": [
      "Native-PAGE",
      "Blue Native-PAGE",
      "非变性电泳",
      "天然蛋白复合物",
      "考马斯亮蓝G-250",
      "Digitonin DDM",
      "BN-PAGE"
    ]
  },
  {
    "id": "he-staining-paraffin-frozen",
    "title": "组织切片苏木精-伊红（H&E）染色、分化返蓝与中性树胶封片标准规程",
    "category": "细胞成像",
    "icon": "Microscope",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "基础",
    "duration": "1.5-3小时",
    "description": "涵盖石蜡切片脱蜡水化与冰冻切片复温固定、苏木精细胞核染色、盐酸酒精精准分化返蓝、伊红胞质复染以及彻底梯度脱水透明与中性树胶封片全流程，是组织病理形态学评估与免疫组化对照的基础标准方法。",
    "aliases": [
      "H&E",
      "HE染色",
      "苏木精伊红染色",
      "Hematoxylin and Eosin",
      "石蜡切片HE",
      "冰冻切片HE",
      "病理形态学染色",
      "中性树胶封片"
    ]
  },
  {
    "id": "multiplex-ihc-tsa",
    "title": "多重荧光免疫组化（mIHC / TSA 酪胺信号放大）多轮热修复洗脱与光谱拆分指南",
    "category": "细胞成像",
    "icon": "Microscope",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "高级",
    "duration": "2-3天",
    "description": "利用酪胺信号放大（TSA / Opal）在 HRP 催化下将荧光酪胺共价沉积于靶抗原邻近酪氨酸残基的原理，通过多轮热诱导抗原修复（HIER）洗脱前一轮一抗与二抗而不丢失荧光信号，实现同一张 FFPE 切片上使用同种属一抗进行 4–7 重原位蛋白共染与多光谱拆分定量。",
    "aliases": [
      "mIHC",
      "mIF",
      "TSA",
      "Opal",
      "多重荧光免疫组化",
      "酪胺信号放大",
      "Tyramide Signal Amplification",
      "光谱拆分"
    ]
  },
  {
    "id": "live-cell-organelle-fluorescent-probes",
    "title": "活细胞细胞器荧光探针（MitoTracker / LysoTracker / ER-Tracker / Hoechst）共聚焦成像指南",
    "category": "细胞成像",
    "icon": "Microscope",
    "iconColor": "text-cyan-600",
    "bgColor": "bg-cyan-50",
    "difficulty": "中级",
    "duration": "1-2小时",
    "description": "规范使用细胞膜透过性活细胞荧光探针同步标记线粒体、溶酶体、内质网与细胞核，重点控制无酚红成像环境、纳摩尔低浓度负载、光毒性抑制以及醛类固定保留性差异，获得真实未受损的亚细胞动态结构图像。",
    "aliases": [
      "MitoTracker",
      "LysoTracker",
      "ER-Tracker",
      "Hoechst 33342",
      "活细胞成像",
      "细胞器探针",
      "Live Cell Imaging",
      "共聚焦活细胞"
    ]
  },
  {
    "id": "tunel-tissue-cell-apoptosis",
    "title": "TUNEL 细胞与组织原位凋亡荧光 / 显色检测及蛋白酶 K 消化度控制指南",
    "category": "细胞成像",
    "icon": "Microscope",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "中级",
    "duration": "3-5小时",
    "description": "利用末端脱氧核苷酸转移酶（TdT）将荧光素（FITC/TMR）或生物素标记的 dUTP 催化掺入凋亡细胞基因组 DNA 断裂产生的 3'-OH 末端，涵盖石蜡切片、冰冻切片及贴壁细胞的通透控制、严苛阳性/阴性对照与荧光/HRP-DAB 显色判读。",
    "aliases": [
      "TUNEL",
      "原位凋亡检测",
      "末端脱氧核苷酸转移酶",
      "dUTP切口末端标记",
      "DNA断裂凋亡",
      "Apoptosis staining",
      "蛋白酶K消化"
    ]
  },
  {
    "id": "special-histology-masson-sirius-oilredo",
    "title": "病理特殊染色（Masson 三色、天狼星红胶原偏振光与冰冻切片油红 O 脂滴染色）实验指南",
    "category": "细胞成像",
    "icon": "Microscope",
    "iconColor": "text-red-600",
    "bgColor": "bg-red-50",
    "difficulty": "中级",
    "duration": "2-4小时",
    "description": "系统汇总三大高频组织病理特殊染色标准操作：用于纤维化定量评估的 Masson 三色染色、可区分 I/III 型胶原成熟度的天狼星红偏振光染色，以及严禁接触有机溶剂脱水的冰冻切片油红 O 中性脂滴染色，并明确各自关键分化与封片禁忌。",
    "aliases": [
      "Masson",
      "马松三色染色",
      "天狼星红",
      "Picro-Sirius Red",
      "油红O",
      "Oil Red O",
      "胶原纤维染色",
      "脂滴染色"
    ]
  },
  {
    "id": "brain-slice-whole-cell-patch-clamp",
    "title": "急性脑片制备、碳氧混合气灌流与全细胞膜片钳（Whole-Cell Patch Clamp）电生理记录指南",
    "category": "细胞成像",
    "icon": "Brain",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "高级",
    "duration": "3-6小时",
    "description": "系统规范成年/幼年小鼠急性脑片振动切片制备、蔗糖或 NMDG-HEPES 保护性切片液与 95% O2 / 5% CO2 碳氧混合气持续鼓泡维护、玻璃微电极拉制与内液渗透压匹配、吉欧封接（≥1 GΩ）破膜以及串联电阻质控全流程，适用于动作电位与突触电流记录。",
    "aliases": [
      "Patch Clamp",
      "全细胞膜片钳",
      "急性脑片",
      "aCSF",
      "电生理记录",
      "Whole-cell recording",
      "EPSC",
      "动作电位记录"
    ]
  },
  {
    "id": "cell-painting-high-content-imaging",
    "title": "高内涵表型筛选（Cell Painting 六通道细胞器染色）与图像特征提取实验指南",
    "category": "细胞成像",
    "icon": "Microscope",
    "iconColor": "text-fuchsia-600",
    "bgColor": "bg-fuchsia-50",
    "difficulty": "中级",
    "duration": "4-6小时",
    "description": "基于国际标准化 JUMP-CP / Bray 方案的五染料六细胞器荧光形态学筛选规程，在单孔内同步标记细胞核、内质网、核仁/胞质 RNA、肌动蛋白骨架、高尔基体/质膜及线粒体，涵盖 384 孔边缘效应防控、活体先染顺序及平场校正特征提取。",
    "aliases": [
      "Cell Painting",
      "高内涵成像",
      "HCS",
      "JUMP-CP",
      "表型筛选",
      "Morphological Profiling",
      "CellProfiler",
      "六通道细胞器染色"
    ]
  },
  {
    "id": "tissue-clearing-light-sheet-imaging",
    "title": "组织透明化（亲水型 CUBIC / 水凝胶型 CLARITY）与光片显微镜三维重构样品制备指南",
    "category": "细胞成像",
    "icon": "Brain",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "高级",
    "duration": "5-14天",
    "description": "涵盖完整小鼠脑、胚胎或实质脏器的彻底心脏灌流去血、亲水脱脂（CUBIC-L）或水凝胶锚定（CLARITY / SDS）脱脂选择、多日深层全组织免疫荧光渗透染色及高折光率匹配液（RI 1.45–1.52）平衡，适配光片荧光显微镜（LSFM）高分辨率三维体积重构。",
    "aliases": [
      "组织透明化",
      "CUBIC",
      "CLARITY",
      "Tissue Clearing",
      "光片显微镜",
      "LSFM",
      "全脑3D成像",
      "折光率匹配"
    ]
  },
  {
    "id": "single-nuclei-isolation-snrnaseq",
    "title": "冻存组织单细胞核抽提纯化（snRNA-seq / snATAC-seq 无碎片核悬液制备）实验指南",
    "category": "单细胞分析",
    "icon": "CircleDot",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "高级",
    "duration": "1.5-3小时",
    "description": "专为液氮速冻临床活检、成年脑组织、心肌、脂肪及高纤维化难解离组织设计的低温单细胞核分离纯化规程，全程依赖预冷与 RNase 抑制剂保护核内前体 mRNA，配合碘克沙醇密度梯度离心或 FANS 分选彻底清除髓鞘与环境 RNA 碎片。",
    "aliases": [
      "snRNA-seq",
      "snATAC-seq",
      "单细胞核抽提",
      "Single Nuclei Isolation",
      "冻存组织单细胞",
      "Dounce匀浆",
      "核悬液制备",
      "EZ lysis"
    ]
  },
  {
    "id": "spatial-transcriptomics-visium-ish",
    "title": "空间转录组（Visium / 原位杂交空间成像）冰冻与 FFPE 组织包埋、RIN/DV200 质控及透化优化指南",
    "category": "单细胞分析",
    "icon": "CircleDot",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "高级",
    "duration": "2-3天",
    "description": "涵盖空间转录组（Fresh-Frozen 与 FFPE Visium / 亚细胞原位杂交）高昂捕集芯片上机前的关键样本质控与制备：液氮预冷异戊烷 OCT 无冰晶包埋、强制 RIN/DV200 阈值筛查、切片精准贴合基准框以及胃蛋白酶透化时间梯度优化，避免横向扩散与 RNA 降解损失。",
    "aliases": [
      "空间转录组",
      "Visium",
      "Spatial Transcriptomics",
      "OCT包埋",
      "DV200",
      "RIN质控",
      "透化优化",
      "原位杂交空间成像"
    ]
  },
  {
    "id": "cite-seq-cell-hashing",
    "title": "单细胞表面蛋白与转录组联测（CITE-seq ADT 染色与 Cell Hashing 多样本混样）实验指南",
    "category": "单细胞分析",
    "icon": "CircleDot",
    "iconColor": "text-sky-600",
    "bgColor": "bg-sky-50",
    "difficulty": "高级",
    "duration": "2-3小时",
    "description": "利用寡核苷酸条形码偶联抗体（ADT 与 HTO Hashtag）在同一单细胞测序流程中同步定量上百种细胞表面蛋白并实现多样本混样去批次及双体细胞（Doublet）精准去除，重点规避抗体聚集体假尖峰与游离寡核苷酸浪费测序深度问题。",
    "aliases": [
      "CITE-seq",
      "Cell Hashing",
      "ADT",
      "HTO",
      "TotalSeq",
      "单细胞蛋白转录组联测",
      "多样本混样标记",
      "寡核苷酸抗体染色"
    ]
  },
  {
    "id": "perturb-seq-single-cell-crispr",
    "title": "单细胞 CRISPR 扰动转录组筛选（Perturb-seq 低 MOI 感染与直接捕获 sgRNA 建库）实验指南",
    "category": "单细胞分析",
    "icon": "Dna",
    "iconColor": "text-purple-600",
    "bgColor": "bg-purple-50",
    "difficulty": "高级",
    "duration": "7-14天",
    "description": "结合混合式 CRISPR 慢病毒扰动文库与单细胞 RNA-seq 的高通量功能基因组筛选方案，兼容 CROP-seq 与 10x Capture Sequence（CS1/CS2）直接捕获 sgRNA 架构，严格执行低 MOI（≤0.2–0.3）泊松分布单拷贝整合与全周期高覆盖度维持。",
    "aliases": [
      "Perturb-seq",
      "CROP-seq",
      "单细胞CRISPR筛选",
      "Direct Capture sgRNA",
      "低MOI感染",
      "Feature Barcoding",
      "CRISPRi筛选"
    ]
  },
  {
    "id": "edu-click-cell-proliferation",
    "title": "EdU 点击化学（Click Chemistry）法精准测定 S 期 DNA 合成与细胞增殖指南",
    "category": "细胞分析",
    "icon": "BarChart3",
    "iconColor": "text-blue-600",
    "bgColor": "bg-blue-50",
    "difficulty": "基础",
    "duration": "2-4小时",
    "description": "基于胸腺嘧啶类似物 EdU（5-乙炔基-2'-脱氧尿苷）掺入新合成 DNA 后与荧光叠氮化物发生 Cu(I) 催化点击环加成反应的无变性增殖检测方案，免除传统 BrdU 法苛刻的盐酸/高温变性流程，完整保留细胞形态与表面/胞内蛋白抗原表位。",
    "aliases": [
      "EdU",
      "Click Chemistry",
      "点击化学增殖",
      "S期DNA合成",
      "替代BrdU",
      "Cell Proliferation",
      "EdU染色",
      "细胞增殖流式成像"
    ]
  },
  {
    "id": "intracellular-cytokine-staining-ics",
    "title": "流式胞内细胞因子与核内转录因子（ICS / Foxp3 破膜固定及高尔基体阻断）染色指南",
    "category": "细胞分析",
    "icon": "BarChart3",
    "iconColor": "text-orange-600",
    "bgColor": "bg-orange-50",
    "difficulty": "中级",
    "duration": "6-8小时",
    "description": "规范 T/NK 等免疫细胞体外刺激、高尔基体/内质网蛋白转运阻断剂（Brefeldin A / Monensin）选型、可固定死活染料（FVD）预染、表面标志物锁定以及胞质皂苷可逆破膜与核内 Foxp3 专用破膜缓冲液的区分使用。",
    "aliases": [
      "ICS",
      "胞内细胞因子染色",
      "Foxp3染色",
      "Intracellular Cytokine Staining",
      "Brefeldin A",
      "Monensin",
      "PMA Ionomycin",
      "流式核内破膜"
    ]
  },
  {
    "id": "ldh-cytotoxicity-immune-killing",
    "title": "乳酸脱氢酶（LDH）释放细胞毒性检测与免疫效应细胞（CAR-T / NK）体外杀伤实验指南",
    "category": "细胞分析",
    "icon": "Activity",
    "iconColor": "text-red-600",
    "bgColor": "bg-red-50",
    "difficulty": "基础",
    "duration": "5-24小时",
    "description": "通过酶偶联比色或荧光法定量测定细胞膜受损破裂后释放至上清中的稳定胞质酶乳酸脱氢酶（LDH），完整覆盖低血清无酚红体系选择、四项强制性效靶对照孔板布局及精确杀伤百分比计算公式，适用于药物毒性与 CAR-T/NK 体外杀伤效价评价。",
    "aliases": [
      "LDH释放",
      "细胞毒性检测",
      "Cytotoxicity Assay",
      "CAR-T杀伤",
      "NK杀伤实验",
      "效靶比",
      "E:T ratio",
      "乳酸脱氢酶"
    ]
  },
  {
    "id": "primary-t-cell-activation-car",
    "title": "人与小鼠原代 T 细胞分选、CD3/CD28 磁珠激活、IL-2/IL-7/IL-15 扩增与 CAR 病毒转导指南",
    "category": "细胞分离",
    "icon": "FlaskConical",
    "iconColor": "text-green-600",
    "bgColor": "bg-green-50",
    "difficulty": "高级",
    "duration": "7-14天",
    "description": "涵盖人 PBMC 与小鼠脾脏未接触（Untouched）负选 CD3+/CD4+/CD8+ T 细胞、抗 CD3/CD28 磁珠或包被板活化、IL-7/IL-15 中心记忆表型维持与高浓度 IL-2 耗竭权衡、RetroNectin 增强慢/逆转录病毒 CAR 转导以及第 4–6 天必须执行的脱磁珠质控流程。",
    "aliases": [
      "原代T细胞激活",
      "CAR-T转导",
      "Dynabeads CD3 CD28",
      "IL-7 IL-15扩增",
      "RetroNectin",
      "T细胞负选",
      "Mouse T cell culture",
      "脱磁珠"
    ]
  },
  {
    "id": "solid-tissue-enzymatic-dissociation",
    "title": "小鼠实体组织与肿瘤（胶原酶 / DNase I 含钙镁体系）高活率单细胞悬液制备指南",
    "category": "细胞分离",
    "icon": "FlaskConical",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "中级",
    "duration": "1.5-2.5小时",
    "description": "专为小鼠实体瘤、肝脏、肺脏及纤维化脏器设计的高活率酶法解离方案，严格区分含钙镁消化缓冲液与后续含 EDTA 终止/分选缓冲液，通过优选胶原酶 IV 与 DNase I 联用最大程度保留免疫细胞敏感表面抗原表位。",
    "aliases": [
      "实体组织解离",
      "肿瘤单细胞悬液",
      "胶原酶IV",
      "Collagenase IV",
      "DNase I",
      "Tumor dissociation",
      "组织消化",
      "高活率单细胞"
    ]
  },
  {
    "id": "mouse-bmdm-bmdc-differentiation",
    "title": "小鼠骨髓来源巨噬细胞（BMDM，M-CSF 诱导）与树突状细胞（BMDC）分离分化及极化指南",
    "category": "细胞分离",
    "icon": "FlaskConical",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "中级",
    "duration": "7-10天",
    "description": "系统规范小鼠无菌股骨与胫骨剥离冲髓、BMDM 在非 TC 处理培养皿中经 M-CSF（或 L929 条件培养基）诱导 7 天及无胰酶冷 EDTA 温和收细胞流程，附带 M1/M2 极化诱导条件、F4/80+CD11b+ 质控及 GM-CSF/Flt3L 诱导 BMDC 差异化操作。",
    "aliases": [
      "BMDM",
      "BMDC",
      "骨髓来源巨噬细胞",
      "树突状细胞分化",
      "M-CSF诱导",
      "L929条件培养基",
      "M1 M2极化",
      "骨髓冲髓"
    ]
  },
  {
    "id": "indirect-elisa-antibody-titer",
    "title": "间接法 ELISA 测定血清 / 杂交瘤单抗效价与四参数逻辑斯蒂（4PL）拟合实验指南",
    "category": "免疫检测",
    "icon": "Droplets",
    "iconColor": "text-green-600",
    "bgColor": "bg-green-50",
    "difficulty": "基础",
    "duration": "1-2天",
    "description": "规范高吸附酶标板抗原包被（无杂蛋白缓冲液）、封闭防非特异吸附、免疫前阴性血清基线设置、系列倍比稀释、HRP-TMB 显色读数及终点效价（P/N ≥ 2.1）与四参数逻辑斯蒂（4PL）EC50 拟合算法，适用于疫苗免疫血清滴度及单抗杂交瘤初筛。",
    "aliases": [
      "间接法ELISA",
      "血清抗体效价",
      "Antibody Titer",
      "Indirect ELISA",
      "4PL拟合",
      "EC50计算",
      "杂交瘤筛选",
      "包被缓冲液"
    ]
  },
  {
    "id": "multiplex-bead-cytokine-assay",
    "title": "流式微球多因子联检（CBA / Luminex 液相芯片）高通量定量细胞因子谱实验指南",
    "category": "免疫检测",
    "icon": "Droplets",
    "iconColor": "text-blue-600",
    "bgColor": "bg-blue-50",
    "difficulty": "中级",
    "duration": "3-5小时",
    "description": "利用不同荧光强度比例编码（Luminex 磁珠/微球）或粒径/荧光二维编码（CBA 流式微球）的捕获微球体系，仅需 25–50 μL 珍贵血清、肺泡灌洗液或细胞上清即可单孔同步定量 10–40 种细胞因子与趋化因子，涵盖避光防聚混球、高速除颗粒防堵液路及 5PL 加权曲线拟合。",
    "aliases": [
      "CBA",
      "Luminex",
      "液相芯片多因子",
      "Cytometric Bead Array",
      "Multiplex Cytokine",
      "多因子联检",
      "流式微球检测",
      "5PL拟合"
    ]
  },
  {
    "id": "trizol-total-rna-extraction",
    "title": "TRIzol 酚氯仿法提取细胞与组织高质量总 RNA 及完整性（RIN）质控指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-emerald-600",
    "bgColor": "bg-emerald-50",
    "difficulty": "基础",
    "duration": "1.5-2小时",
    "description": "基于酸性异硫氰酸胍-苯酚-氯仿相分离原理提取哺乳动物细胞与组织高质量总 RNA，涵盖防基因组/苯酚残留、低投入量糖原共沉淀与 RIN/A260/230 质控标准。",
    "aliases": [
      "TRIzol",
      "RNA提取",
      "总RNA",
      "酚氯仿",
      "Total RNA",
      "RIN",
      "RNA integrity",
      "异丙醇沉淀"
    ]
  },
  {
    "id": "cut-and-tag-assay",
    "title": "CUT&Tag 低起始量靶向染色质蛋白互作与组蛋白修饰建库实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-indigo-600",
    "bgColor": "bg-indigo-50",
    "difficulty": "高级",
    "duration": "2天",
    "description": "利用 Concanavalin A 磁珠固定微量完整细胞或细胞核，结合抗体引导 pA-Tn5 转座体在 300 mM 高盐防非特异开放染色质条件下实现原位靶向切割与直接 PCR 建库。",
    "aliases": [
      "CUT&Tag",
      "CUT and Tag",
      "pA-Tn5",
      "表观遗传",
      "组蛋白修饰",
      "ConA磁珠",
      "ChIP替代",
      "H3K27me3"
    ]
  },
  {
    "id": "gibson-assembly-site-directed-mutagenesis",
    "title": "同源重组无缝克隆（Gibson Assembly）与 DpnI 消化定点突变实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-sky-600",
    "bgColor": "bg-sky-50",
    "difficulty": "中级",
    "duration": "1-2天",
    "description": "涵盖多片段等温无缝同源重组（Gibson Assembly）引物重叠区 Tm 与摩尔比设计，以及基于 dam+ 甲基化模板 DpnI 消化消除母本背景的定点突变完整流程与全长测序验证。",
    "aliases": [
      "Gibson",
      "Gibson Assembly",
      "无缝克隆",
      "同源重组",
      "定点突变",
      "SDM",
      "DpnI",
      "Site-directed mutagenesis"
    ]
  },
  {
    "id": "bacterial-growth-mic-cfu",
    "title": "细菌生长曲线测定、微量肉汤稀释法最低抑菌浓度（MIC）与平板菌落计数（CFU）指南",
    "category": "分子生物学",
    "icon": "FlaskConical",
    "iconColor": "text-amber-600",
    "bgColor": "bg-amber-50",
    "difficulty": "基础",
    "duration": "2-3天",
    "description": "标准微生物表型定量三大基石实验：覆盖 OD600 线性稀释校正生长曲线、CLSI 推荐阳离子调节 Mueller-Hinton 肉汤微量稀释法 MIC 药敏测定，以及 30–300 菌落区间精准 CFU 活菌计数。",
    "aliases": [
      "MIC",
      "CFU",
      "生长曲线",
      "OD600",
      "药敏",
      "微量肉汤稀释",
      "CAMHB",
      "McFarland",
      "抗菌实验"
    ]
  },
  {
    "id": "base-editing-prime-editing",
    "title": "单碱基编辑（CBE / ABE）与先导编辑（Prime Editing pegRNA 设计及靶点深测序验证）实验指南",
    "category": "分子生物学",
    "icon": "Dna",
    "iconColor": "text-violet-600",
    "bgColor": "bg-violet-50",
    "difficulty": "高级",
    "duration": "5-7天",
    "description": "不依赖 DNA 双链断裂（DSB）的精准基因编辑标准化流程，覆盖 CBE/ABE 窗口与旁观者编辑评估、epegRNA 的 PBS/RTT 矩阵筛选及 EditR/CRISPResso2 深度扩增子定量验证。",
    "aliases": [
      "Base Editing",
      "Prime Editing",
      "CBE",
      "ABE",
      "pegRNA",
      "epegRNA",
      "单碱基编辑",
      "先导编辑",
      "CRISPResso2"
    ]
  },
  {
    "id": "cfdna-ctdna-liquid-biopsy",
    "title": "血浆游离核酸（cfDNA / ctDNA）双步离心防白细胞基因组污染分离与磁珠提取质控指南",
    "category": "分子生物学",
    "icon": "Droplets",
    "iconColor": "text-rose-600",
    "bgColor": "bg-rose-50",
    "difficulty": "中级",
    "duration": "2-3小时",
    "description": "标准液体活检前处理与游离 DNA 提取流程：严格界定 EDTA 与 Streck 保存管温控红线、1,600×g + 16,000×g 双步离心去白细胞与凋亡碎片、167 bp 单核小体片段保真回收及 Qubit/TapeStation 质控。",
    "aliases": [
      "cfDNA",
      "ctDNA",
      "液体活检",
      "游离DNA",
      "Streck管",
      "双步离心",
      "Liquid biopsy",
      "Cell-free DNA"
    ]
  },
  {
    "id": "ddpcr-crispr-diagnostics",
    "title": "微滴式数字 PCR（ddPCR 泊松绝对定量）与 CRISPR-Cas12a / Cas13a 反式切割核酸检测指南",
    "category": "分子生物学",
    "icon": "Activity",
    "iconColor": "text-teal-600",
    "bgColor": "bg-teal-50",
    "difficulty": "高级",
    "duration": "3-5小时",
    "description": "涵盖超灵敏核酸绝对定量与恒温快检两大核心技术：20,000 油包水微滴 ddPCR 泊松分布定量质控规范，以及 RPA/LAMP 等温预扩增耦合 Cas12a/Cas13a 反式切割与严防气溶胶防污染闭环操作。",
    "aliases": [
      "ddPCR",
      "数字PCR",
      "泊松分布",
      "CRISPR诊断",
      "SHERLOCK",
      "DETECTR",
      "Cas12a",
      "Cas13a",
      "反式切割"
    ]
  }
];
