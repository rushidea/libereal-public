import { brandDescriptions } from '@/data/brands';
import { productCategories } from '@/data/categories';

export type CanonicalConceptKind = 'brand' | 'target' | 'media' | 'reagent' | 'method' | 'species' | 'taxonomy' | 'consumable';

export interface CanonicalConceptGroup {
  readonly id: string;
  readonly kind: CanonicalConceptKind;
  readonly terms: readonly string[];
  /**
   * Short ASCII abbreviations (e.g. PDA, NA, BS, TB, LB, EMB) that only map to
   * this media concept at index time when the product is in a microbiology/media
   * context (preventing antibody aliases like "Na" or "BS" from becoming media).
   */
  readonly contextGatedTerms?: readonly string[];
}

/**
 * Bidirectional brand & sub-brand alias groups (public catalog entities only).
 */
export const BRAND_CONCEPT_GROUPS: readonly CanonicalConceptGroup[] = [
  { id: 'brand_thermo', kind: 'brand', terms: ['Thermo Fisher', 'Thermo Fisher Scientific', 'Thermo', 'Thermo Scientific', '赛默飞'] },
  { id: 'brand_gibco', kind: 'brand', terms: ['Gibco', '吉布科', '吉博科'] },
  { id: 'brand_invitrogen', kind: 'brand', terms: ['Invitrogen', '英杰'] },
  { id: 'brand_fisher', kind: 'brand', terms: ['Fisher BioReagents', 'Fisher'] },
  { id: 'brand_abcam', kind: 'brand', terms: ['Abcam', '艾博抗'] },
  { id: 'brand_sigma', kind: 'brand', terms: ['Sigma-Aldrich', 'Sigma', 'Aldrich', 'MilliporeSigma', 'Millipore', 'Merck', '西格玛', '默克'] },
  { id: 'brand_cst', kind: 'brand', terms: ['CST', 'Cell Signaling', 'Cell Signaling Technology'] },
  { id: 'brand_biosharp', kind: 'brand', terms: ['Biosharp', '白鲨'] },
  { id: 'brand_labselect', kind: 'brand', terms: ['Labselect', '甄选'] },
  { id: 'brand_proteintech', kind: 'brand', terms: ['Proteintech', 'Proteintech Group', 'PTG', '武汉三鹰', '三鹰'] },
  { id: 'brand_dojindo', kind: 'brand', terms: ['Dojindo', '同仁', '同仁化学'] },
  { id: 'brand_novoprotein', kind: 'brand', terms: ['近岸蛋白', 'NovoProtein'] },
  { id: 'brand_abcepta', kind: 'brand', terms: ['Abcepta'] },
  { id: 'brand_corning', kind: 'brand', terms: ['Corning', '康宁'] },
  { id: 'brand_falcon', kind: 'brand', terms: ['Falcon'] },
  { id: 'brand_eppendorf', kind: 'brand', terms: ['Eppendorf', '艾本德'] },
  { id: 'brand_beyotime', kind: 'brand', terms: ['Beyotime', '碧云天'] },
  { id: 'brand_vazyme', kind: 'brand', terms: ['Vazyme', '诺唯赞'] },
  { id: 'brand_takara', kind: 'brand', terms: ['Takara', '宝生物'] },
  { id: 'brand_biorad', kind: 'brand', terms: ['Bio-Rad', '伯乐'] },
  { id: 'brand_roche', kind: 'brand', terms: ['Roche', '罗氏'] },
  { id: 'brand_qiagen', kind: 'brand', terms: ['QIAGEN', '凯杰'] },
  { id: 'brand_multisciences', kind: 'brand', terms: ['MultiSciences', '联科', '联科生物'] },
  { id: 'brand_haibo', kind: 'brand', terms: ['青岛海博', '海博'] },
];

/**
 * Strictly equivalent canonical lab concepts (index-time & query-time unified).
 * Every term in a group maps to one canonical token `c_<id>`, avoiding query-time OR explosion.
 */
export const LAB_CONCEPT_GROUPS: readonly CanonicalConceptGroup[] = [
  // Biomarkers, CD aliases, and Greek/hyphenated target equivalents
  { id: 'tgt_pdl1', kind: 'target', terms: ['PD-L1', 'PDL1', 'CD274', 'B7-H1'] },
  { id: 'tgt_pd1', kind: 'target', terms: ['PD-1', 'PD1', 'CD279'] },
  { id: 'tgt_cd31', kind: 'target', terms: ['CD31', 'PECAM-1', 'PECAM1'] },
  { id: 'tgt_cd90', kind: 'target', terms: ['CD90', 'Thy1', 'Thy-1'] },
  { id: 'tgt_actb', kind: 'target', terms: ['β-actin', 'beta-actin', 'beta actin', 'ACTB'] },
  { id: 'tgt_tnfa', kind: 'target', terms: ['TNF-α', 'TNF alpha', 'TNF-alpha', 'TNFα', 'TNFa'] },
  { id: 'tgt_il1b', kind: 'target', terms: ['IL-1β', 'IL-1 beta', 'IL-1b', 'IL1B'] },
  { id: 'tgt_il1a', kind: 'target', terms: ['IL-1α', 'IL-1 alpha', 'IL-1a', 'IL1A'] },
  { id: 'tgt_ifng', kind: 'target', terms: ['IFN-γ', 'IFN gamma', 'IFN-gamma', 'IFNg', 'IFNG'] },
  { id: 'tgt_ifna', kind: 'target', terms: ['IFN-α', 'IFN alpha', 'IFN-alpha', 'IFNA'] },
  { id: 'tgt_tgfb', kind: 'target', terms: ['TGF-β', 'TGF beta', 'TGF-beta', 'TGFb', 'TGFB'] },
  { id: 'tgt_tgfb1', kind: 'target', terms: ['TGF-β1', 'TGF beta 1', 'TGF-beta1', 'TGFB1'] },
  { id: 'tgt_nfkb', kind: 'target', terms: ['NF-κB', 'NF-kB', 'NFkB', 'NF kappa B'] },
  { id: 'tgt_ki67', kind: 'target', terms: ['Ki-67', 'Ki67', 'MKI67'] },
  { id: 'tgt_tp53', kind: 'target', terms: ['p53', 'TP53'] },

  // Microbiology & culture media (standard textbook/GB abbreviations <-> CN/EN full names)
  { id: 'media_pda', kind: 'media', terms: ['PDA', '马铃薯葡萄糖', 'Potato Dextrose'], contextGatedTerms: ['PDA'] },
  { id: 'media_pdb', kind: 'media', terms: ['PDB', 'PD水', '马铃薯葡萄糖水', 'Potato Dextrose Broth'], contextGatedTerms: ['PDB'] },
  { id: 'media_pca', kind: 'media', terms: ['PCA', '平板计数琼脂', 'Plate Count Agar'], contextGatedTerms: ['PCA'] },
  { id: 'media_mpc', kind: 'media', terms: ['MPC', '乳平板计数琼脂'], contextGatedTerms: ['MPC'] },
  { id: 'media_emb', kind: 'media', terms: ['EMB', '伊红美蓝', 'Eosin Methylene Blue'], contextGatedTerms: ['EMB'] },
  { id: 'media_sda', kind: 'media', terms: ['SDA', '沙氏葡萄糖琼脂', '沙氏琼脂', 'Sabouraud Dextrose Agar'], contextGatedTerms: ['SDA'] },
  { id: 'media_na', kind: 'media', terms: ['NA', '营养琼脂', 'Nutrient Agar'], contextGatedTerms: ['NA'] },
  { id: 'media_nb', kind: 'media', terms: ['NB', '营养肉汤', 'Nutrient Broth'], contextGatedTerms: ['NB'] },
  { id: 'media_mac', kind: 'media', terms: ['MAC', '麦康凯', 'MacConkey'], contextGatedTerms: ['MAC'] },
  { id: 'media_ct_smac', kind: 'media', terms: ['CT-SMAC', '改良山梨醇麦康凯'], contextGatedTerms: ['CT-SMAC'] },
  { id: 'media_xld', kind: 'media', terms: ['XLD', '木糖赖氨酸脱氧胆盐'], contextGatedTerms: ['XLD'] },
  { id: 'media_ttb', kind: 'media', terms: ['TTB', '四硫磺酸钠煌绿'], contextGatedTerms: ['TTB'] },
  { id: 'media_sc', kind: 'media', terms: ['SC', '亚硒酸盐胱氨酸'], contextGatedTerms: ['SC'] },
  { id: 'media_sf', kind: 'media', terms: ['SF', '亚硒酸盐增菌液'], contextGatedTerms: ['SF'] },
  { id: 'media_bs', kind: 'media', terms: ['BS', '亚硫酸铋琼脂'], contextGatedTerms: ['BS'] },
  { id: 'media_tsa', kind: 'media', terms: ['TSA', '胰蛋白胨大豆琼脂', '胰酪胨大豆琼脂', '大豆酪蛋白琼脂', 'Tryptic Soy Agar'], contextGatedTerms: ['TSA'] },
  { id: 'media_tsb', kind: 'media', terms: ['TSB', '胰蛋白胨大豆肉汤', '胰酪胨大豆肉汤', '胰酪大豆胨液体培养基', 'Tryptic Soy Broth'], contextGatedTerms: ['TSB'] },
  { id: 'media_ftg', kind: 'media', terms: ['FTG', '液体硫乙醇酸盐培养基', '硫乙醇酸盐流体培养基', 'Fluid Thioglycollate'], contextGatedTerms: ['FTG'] },
  { id: 'media_bhi', kind: 'media', terms: ['BHI', '脑心浸出液', '脑心浸液', 'Brain Heart Infusion'], contextGatedTerms: ['BHI'] },
  { id: 'media_bhia', kind: 'media', terms: ['BHIA', '脑心浸液琼脂', '脑心浸出液琼脂'], contextGatedTerms: ['BHIA'] },
  { id: 'media_bpw', kind: 'media', terms: ['BPW', '缓冲蛋白胨水', 'Buffered Peptone Water'], contextGatedTerms: ['BPW'] },
  { id: 'media_apw', kind: 'media', terms: ['APW', '碱性蛋白胨水', 'Alkaline Peptone Water'], contextGatedTerms: ['APW'] },
  { id: 'media_bgb', kind: 'media', terms: ['BGB', '亮绿乳糖胆盐'], contextGatedTerms: ['BGB'] },
  { id: 'media_bglb', kind: 'media', terms: ['BGLB', '煌绿乳糖胆盐'], contextGatedTerms: ['BGLB'] },
  { id: 'media_ee', kind: 'media', terms: ['EE肉汤', '肠道菌增菌肉汤', '煌绿胆盐葡萄糖肉汤'] },
  { id: 'media_lst', kind: 'media', terms: ['LST', '月桂基硫酸盐胰蛋白胨'], contextGatedTerms: ['LST'] },
  { id: 'media_tsi', kind: 'media', terms: ['TSI', '三糖铁'], contextGatedTerms: ['TSI'] },
  { id: 'media_cmm', kind: 'media', terms: ['CMM', '庖肉培养基'], contextGatedTerms: ['CMM'] },
  { id: 'media_vrba', kind: 'media', terms: ['VRBA', '结晶紫中性红胆盐琼脂'], contextGatedTerms: ['VRBA'] },
  { id: 'media_vrbga', kind: 'media', terms: ['VRBGA', '结晶紫中性红胆盐葡萄糖琼脂'], contextGatedTerms: ['VRBGA'] },
  { id: 'media_myp', kind: 'media', terms: ['MYP', '甘露醇卵黄多粘菌素B琼脂'], contextGatedTerms: ['MYP'] },
  { id: 'media_tsc', kind: 'media', terms: ['TSC', '胰胨-亚硫酸盐-环丝氨酸'], contextGatedTerms: ['TSC'] },
  { id: 'media_tssb', kind: 'media', terms: ['TSSB', '胰酪胨大豆羊血琼脂'], contextGatedTerms: ['TSSB'] },
  { id: 'media_tpgyt', kind: 'media', terms: ['TPGYT', '胰蛋白胨葡萄糖酵母浸膏肉汤'], contextGatedTerms: ['TPGYT'] },
  { id: 'media_pncc', kind: 'media', terms: ['PNCC', '蛋白胨-氯化钠-纤维二糖-多粘菌素E'], contextGatedTerms: ['PNCC'] },
  { id: 'media_dfi', kind: 'media', terms: ['DFI', '阪崎肠杆菌显色培养基'], contextGatedTerms: ['DFI'] },
  { id: 'media_mccda', kind: 'media', terms: ['mCCDA', '改良CCD琼脂'], contextGatedTerms: ['mCCDA'] },
  { id: 'media_tb', kind: 'media', terms: ['TB', 'Terrific Broth'], contextGatedTerms: ['TB'] },
  { id: 'media_lb', kind: 'media', terms: ['LB', 'Luria-Bertani'], contextGatedTerms: ['LB'] },

  // High-frequency bilingual categories, product types & modifiers
  { id: 'tax_antibody', kind: 'taxonomy', terms: ['抗体', 'Antibody', 'Antibodies'] },
  { id: 'tax_primary_ab', kind: 'taxonomy', terms: ['一抗', 'Primary Antibody'] },
  { id: 'tax_secondary_ab', kind: 'taxonomy', terms: ['二抗', 'Secondary Antibody'] },
  { id: 'tax_monoclonal', kind: 'taxonomy', terms: ['单抗', '单克隆抗体', 'Monoclonal', 'mAb'] },
  { id: 'tax_polyclonal', kind: 'taxonomy', terms: ['多抗', '多克隆抗体', 'Polyclonal', 'pAb'] },
  { id: 'tax_recombinant_protein', kind: 'taxonomy', terms: ['重组蛋白', 'Recombinant Protein'] },
  { id: 'tax_recombinant', kind: 'taxonomy', terms: ['重组', 'Recombinant'] },
  { id: 'tax_inhibitor', kind: 'taxonomy', terms: ['抑制剂', 'Inhibitor'] },
  { id: 'tax_agonist', kind: 'taxonomy', terms: ['激动剂', 'Agonist'] },
  { id: 'tax_antagonist', kind: 'taxonomy', terms: ['拮抗剂', 'Antagonist'] },
  { id: 'tax_kit', kind: 'taxonomy', terms: ['试剂盒', 'Kit'] },
  { id: 'tax_peptide', kind: 'taxonomy', terms: ['多肽', 'Peptide'] },
  { id: 'tax_probe', kind: 'taxonomy', terms: ['探针', 'Probe'] },
  { id: 'tax_substrate', kind: 'taxonomy', terms: ['底物', 'Substrate'] },
  { id: 'tax_buffer', kind: 'taxonomy', terms: ['缓冲液', 'Buffer'] },
  { id: 'tax_phospho', kind: 'taxonomy', terms: ['磷酸化', 'Phospho'] },
  { id: 'tax_conjugate', kind: 'taxonomy', terms: ['偶联', '直标', 'Conjugate'] },

  // Applications & methods
  { id: 'mtd_wb', kind: 'method', terms: ['WB', 'Western Blot', '免疫印迹'] },
  { id: 'mtd_ihc', kind: 'method', terms: ['IHC', '免疫组化'] },
  { id: 'mtd_if', kind: 'method', terms: ['IF', '免疫荧光'] },
  { id: 'mtd_fc', kind: 'method', terms: ['FC', 'FACS', '流式', '流式细胞', 'Flow Cytometry'] },
  { id: 'mtd_ip', kind: 'method', terms: ['IP', '免疫沉淀'] },
  { id: 'mtd_chip', kind: 'method', terms: ['ChIP', '染色质免疫沉淀'] },
  { id: 'mtd_elisa', kind: 'method', terms: ['ELISA', '酶联免疫'] },
  { id: 'mtd_ecl', kind: 'method', terms: ['发光液', '显影液', 'ECL', '化学发光'] },
  { id: 'mtd_rt', kind: 'method', terms: ['反转录', '逆转录', 'cDNA'] },
  { id: 'mtd_qpcr', kind: 'method', terms: ['qPCR', '定量PCR', '荧光定量', 'RT-qPCR'] },
  { id: 'mtd_electrophoresis', kind: 'method', terms: ['跑胶', '电泳', 'SDS-PAGE', '凝胶'] },
  { id: 'mtd_marker', kind: 'method', terms: ['分子量标准', 'Marker', 'Ladder'] },
  { id: 'mtd_restriction', kind: 'method', terms: ['限制性内切酶', '内切酶', 'Restriction Enzyme'] },
  { id: 'mtd_cck8', kind: 'method', terms: ['CCK8', 'CCK-8'] },
  { id: 'mtd_apoptosis', kind: 'method', terms: ['凋亡', 'Annexin', 'Apoptosis'] },
  { id: 'mtd_ros', kind: 'method', terms: ['活性氧', 'ROS'] },

  // Species & hosts
  { id: 'sp_human', kind: 'species', terms: ['人源', 'Human', '人'] },
  { id: 'sp_mouse', kind: 'species', terms: ['小鼠', '鼠源', 'Mouse'] },
  { id: 'sp_rat', kind: 'species', terms: ['大鼠', 'Rat'] },
  { id: 'sp_rabbit', kind: 'species', terms: ['兔源', '兔抗', '兔', 'Rabbit'] },
  { id: 'sp_goat', kind: 'species', terms: ['山羊', '羊抗', 'Goat'] },
  { id: 'sp_alpaca', kind: 'species', terms: ['羊驼', 'Alpaca'] },

  // Cell culture & high-frequency bilingual biochemicals / enzymes
  { id: 'rgt_fbs', kind: 'reagent', terms: ['胎牛血清', 'FBS', 'Fetal Bovine Serum'] },
  { id: 'rgt_trypsin', kind: 'reagent', terms: ['胰酶', '胰蛋白酶', 'Trypsin'] },
  { id: 'rgt_penstrep', kind: 'reagent', terms: ['双抗', '青霉素', '链霉素', 'Pen-Strep', 'Penicillin-Streptomycin'] },
  { id: 'rgt_cryo', kind: 'reagent', terms: ['冻存液', '细胞冻存', 'Cryopreservation'] },
  { id: 'rgt_matrigel', kind: 'reagent', terms: ['基质胶', 'Matrigel'] },
  { id: 'rgt_mycoplasma', kind: 'reagent', terms: ['支原体', 'Mycoplasma'] },
  { id: 'rgt_pbs', kind: 'reagent', terms: ['PBS', '磷酸盐缓冲液'] },
  { id: 'rgt_bsa', kind: 'reagent', terms: ['BSA', '牛血清白蛋白', 'Bovine Serum Albumin'] },
  { id: 'rgt_dmso', kind: 'reagent', terms: ['DMSO', '二甲基亚砜', 'Dimethyl Sulfoxide'] },
  { id: 'rgt_sds', kind: 'reagent', terms: ['SDS', '十二烷基硫酸钠', 'Sodium Dodecyl Sulfate'] },
  { id: 'rgt_tris', kind: 'reagent', terms: ['Tris', '三羟甲基氨基甲烷'] },
  { id: 'rgt_sucrose', kind: 'reagent', terms: ['蔗糖', 'Sucrose'] },
  { id: 'rgt_glycerol', kind: 'reagent', terms: ['甘油', '丙三醇', 'Glycerol'] },
  { id: 'rgt_agarose', kind: 'reagent', terms: ['琼脂糖', 'Agarose'] },
  { id: 'rgt_lysozyme', kind: 'reagent', terms: ['溶菌酶', 'Lysozyme'] },
  { id: 'rgt_collagenase', kind: 'reagent', terms: ['胶原酶', 'Collagenase'] },
  { id: 'rgt_pfa', kind: 'reagent', terms: ['多聚甲醛', 'PFA', 'Paraformaldehyde'] },
  { id: 'rgt_protk', kind: 'reagent', terms: ['蛋白酶K', 'Proteinase K'] },
  { id: 'rgt_tween', kind: 'reagent', terms: ['吐温', 'Tween'] },
  { id: 'rgt_triton', kind: 'reagent', terms: ['曲拉通', 'Triton'] },
  { id: 'rgt_methanol', kind: 'reagent', terms: ['甲醇', 'Methanol'] },
  { id: 'rgt_ethanol', kind: 'reagent', terms: ['乙醇', '无水乙醇', 'Ethanol'] },
  { id: 'rgt_isopropanol', kind: 'reagent', terms: ['异丙醇', 'Isopropanol'] },
  { id: 'rgt_nacl', kind: 'reagent', terms: ['氯化钠', 'NaCl', 'Sodium Chloride'] },
  { id: 'rgt_glucose', kind: 'reagent', terms: ['葡萄糖', 'Glucose'] },
  { id: 'rgt_urea', kind: 'reagent', terms: ['尿素', 'Urea'] },
  { id: 'rgt_imidazole', kind: 'reagent', terms: ['咪唑', 'Imidazole'] },
  { id: 'rgt_heparin', kind: 'reagent', terms: ['肝素', 'Heparin'] },
  { id: 'rgt_dexamethasone', kind: 'reagent', terms: ['地塞米松', 'Dexamethasone'] },
  { id: 'rgt_rnase', kind: 'reagent', terms: ['RNA酶', 'RNase'] },
  { id: 'rgt_dnase', kind: 'reagent', terms: ['DNA酶', 'DNase'] },
  { id: 'rgt_dtt', kind: 'reagent', terms: ['DTT', '二硫苏糖醇', 'Dithiothreitol'] },
  { id: 'rgt_pmsf', kind: 'reagent', terms: ['PMSF', '苯甲基磺酰氟'] },
  { id: 'rgt_edta', kind: 'reagent', terms: ['EDTA', '乙二胺四乙酸'] },
  { id: 'rgt_hepes', kind: 'reagent', terms: ['HEPES', '羟乙基哌嗪乙硫磺酸'] },
  { id: 'rgt_iptg', kind: 'reagent', terms: ['IPTG', '异丙基硫代半乳糖苷'] },
  { id: 'rgt_ampicillin', kind: 'reagent', terms: ['氨苄青霉素', '氨苄西林', 'Ampicillin'] },
  { id: 'rgt_kanamycin', kind: 'reagent', terms: ['卡那霉素', 'Kanamycin'] },
  { id: 'rgt_chloramphenicol', kind: 'reagent', terms: ['氯霉素', 'Chloramphenicol'] },
  { id: 'rgt_puromycin', kind: 'reagent', terms: ['嘌呤霉素', 'Puromycin'] },
  { id: 'rgt_hygromycin', kind: 'reagent', terms: ['潮霉素', 'Hygromycin'] },
  { id: 'rgt_streptavidin', kind: 'reagent', terms: ['链霉亲和素', 'Streptavidin'] },
  { id: 'rgt_biotin', kind: 'reagent', terms: ['生物素', 'Biotin'] },
  { id: 'rgt_hrp', kind: 'reagent', terms: ['HRP', '辣根过氧化物酶'] },
  { id: 'rgt_fitc', kind: 'reagent', terms: ['FITC', '异硫氰酸荧光素'] },
  { id: 'rgt_glycine', kind: 'reagent', terms: ['甘氨酸', 'Glycine'] },
  { id: 'rgt_acrylamide', kind: 'reagent', terms: ['丙烯酰胺', 'Acrylamide'] },
  { id: 'rgt_aps', kind: 'reagent', terms: ['过硫酸铵', 'Ammonium Persulfate'] },
  { id: 'rgt_mercaptoethanol', kind: 'reagent', terms: ['巯基乙醇', 'β-巯基乙醇', 'Mercaptoethanol'] },
  { id: 'rgt_np40', kind: 'reagent', terms: ['NP-40', 'NP40'] },
  { id: 'rgt_skim_milk', kind: 'reagent', terms: ['脱脂奶粉', 'Skim Milk'] },
  { id: 'rgt_paraffin', kind: 'reagent', terms: ['石蜡', 'Paraffin'] },
  { id: 'rgt_hematoxylin', kind: 'reagent', terms: ['苏木素', 'Hematoxylin'] },
  { id: 'rgt_eosin', kind: 'reagent', terms: ['伊红', 'Eosin'] },
  { id: 'rgt_xylene', kind: 'reagent', terms: ['二甲苯', 'Xylene'] },
  { id: 'rgt_acetonitrile', kind: 'reagent', terms: ['乙腈', 'Acetonitrile'] },
  { id: 'rgt_formic_acid', kind: 'reagent', terms: ['甲酸', 'Formic Acid'] },
  { id: 'rgt_acetic_acid', kind: 'reagent', terms: ['乙酸', '冰乙酸', 'Acetic Acid'] },
  { id: 'rgt_citric_acid', kind: 'reagent', terms: ['柠檬酸', 'Citric Acid'] },
  { id: 'rgt_boric_acid', kind: 'reagent', terms: ['硼酸', 'Boric Acid'] },
  { id: 'rgt_kcl', kind: 'reagent', terms: ['氯化钾', 'KCl', 'Potassium Chloride'] },
  { id: 'rgt_mgcl2', kind: 'reagent', terms: ['氯化镁', 'MgCl2', 'Magnesium Chloride'] },
  { id: 'rgt_cacl2', kind: 'reagent', terms: ['氯化钙', 'CaCl2', 'Calcium Chloride'] },
  { id: 'rgt_naoh', kind: 'reagent', terms: ['氢氧化钠', 'NaOH', 'Sodium Hydroxide'] },
  { id: 'rgt_hcl', kind: 'reagent', terms: ['盐酸', 'HCl', 'Hydrochloric Acid'] },
  { id: 'rgt_nahco3', kind: 'reagent', terms: ['碳酸氢钠', 'NaHCO3', 'Sodium Bicarbonate'] },
  { id: 'rgt_glutamine', kind: 'reagent', terms: ['谷氨酰胺', 'L-谷氨酰胺', 'Glutamine'] },
  { id: 'rgt_pyruvate', kind: 'reagent', terms: ['丙酮酸钠', 'Sodium Pyruvate'] },
  { id: 'rgt_phenol_red', kind: 'reagent', terms: ['酚红', 'Phenol Red'] },

  // Lab consumables
  { id: 'csm_tip', kind: 'consumable', terms: ['枪头', '吸头', '移液器吸头', 'Pipette Tip'] },
  { id: 'csm_filter_tip', kind: 'consumable', terms: ['滤芯枪头', '滤芯吸头', 'Filter Tip'] },
  { id: 'csm_ep_tube', kind: 'consumable', terms: ['EP管', '微量离心管', 'Microcentrifuge Tube'] },
  { id: 'csm_centrifuge_tube', kind: 'consumable', terms: ['离心管', 'Centrifuge Tube'] },
  { id: 'csm_cryo_tube', kind: 'consumable', terms: ['冻存管', '细胞冻存管', 'Cryogenic Vial'] },
  { id: 'csm_elisa_plate', kind: 'consumable', terms: ['酶标板', 'ELISA Plate'] },
  { id: 'csm_culture_plate', kind: 'consumable', terms: ['培养板', '细胞培养板', '微孔板', 'Culture Plate'] },
  { id: 'csm_culture_flask', kind: 'consumable', terms: ['培养瓶', '细胞培养瓶', 'Culture Flask'] },
  { id: 'csm_culture_dish', kind: 'consumable', terms: ['培养皿', '细胞培养皿', 'Culture Dish'] },
  { id: 'csm_syringe_filter', kind: 'consumable', terms: ['滤器', '过滤', '针头过滤器', 'Syringe Filter'] },
  { id: 'csm_serological_pipette', kind: 'consumable', terms: ['移液管', '血清移液管', 'Serological Pipette'] },
  { id: 'csm_pipette', kind: 'consumable', terms: ['移液器', '移液枪', 'Pipette'] },
];

export const ALL_CANONICAL_CONCEPTS: readonly CanonicalConceptGroup[] = [
  ...BRAND_CONCEPT_GROUPS,
  ...LAB_CONCEPT_GROUPS,
];

/**
 * One-way user-intent expansions: broad colloquial phrases expand downward to
 * concrete products/targets, while specific targets never expand upward/sideways.
 */
export const ONE_WAY_CONCEPT_EXPANSIONS: Readonly<Record<string, readonly string[]>> = {
  内参: ['内参', 'GAPDH', 'Actin', 'Tubulin'],
  内参抗体: ['内参抗体', '内参', 'GAPDH', 'Actin', 'Tubulin'],
  血清: ['血清', 'FBS', 'Serum'],
  养细胞: ['养细胞', '细胞培养', '细胞生物学'],
  培养基: ['培养基', '培养液', 'Medium', 'DMEM', 'RPMI'],
  培养液: ['培养液', '培养基', 'Medium', 'DMEM', 'RPMI'],
  测蛋白浓度: ['测蛋白浓度', '蛋白定量', '蛋白浓度', 'BCA', 'Bradford'],
  蛋白定量: ['蛋白定量', 'BCA', 'Bradford'],
  蛋白浓度: ['蛋白浓度', '蛋白定量', 'BCA', 'Bradford'],
  封闭液: ['封闭液', '封闭', '脱脂奶粉'],
  裂解液: ['裂解液', 'RIPA', 'Lysis'],
  转印膜: ['转印膜', 'PVDF', 'NC膜'],
  提质粒: ['提质粒', '质粒提取', '质粒', 'Plasmid'],
  质粒提取: ['质粒提取', '质粒', 'Plasmid'],
  提rna: ['提RNA', 'RNA提取', 'RNA', 'TRIzol'],
  rna提取: ['RNA提取', 'RNA', 'TRIzol'],
  提dna: ['提DNA', 'DNA提取', 'DNA'],
  蓝枪头: ['蓝枪头', '移液器吸头', '吸头'],
  黄枪头: ['黄枪头', '移液器吸头', '吸头'],
  白枪头: ['白枪头', '移液器吸头', '吸头'],
  养细胞板: ['细胞培养板', '微孔板'],
};

const EXTRA_CJK_TERMS: readonly string[] = [
  '细胞培养板', '细胞培养瓶', '细胞培养皿', '细胞培养液', '细胞培养基',
  '细胞冻存液', '细胞冻存管', '细胞生物学', '细胞增殖', '细胞凋亡',
  '测蛋白浓度', '胎牛血清', '小牛血清', '马血清', '山羊血清',
  '巴西血源', '澳洲血源', '北美血源', '南美血源', '乌拉圭',
  '蛋白定量', '蛋白浓度', '蛋白酶抑制剂', '磷酸酶抑制剂', '牛血清白蛋白',
  '磷酸盐缓冲液', '胰蛋白酶', '抗体稀释液', '显影液', '发光液', '封闭液',
  '裂解液', '缓冲液', '培养基', '培养液', '培养板', '培养瓶', '培养皿',
  '养细胞', '微量离心管', '移液器吸头', '滤芯吸头', '滤芯枪头',
  '低吸附', '无酶无菌', '无热源', '热灭活', '免疫印迹', '免疫组化',
  '免疫荧光', '免疫沉淀', '酶联免疫', '流式细胞', '质粒提取', '提质粒',
  '分子量标准', '限制性内切酶', '反转录', '逆转录', '活性氧',
  '马铃薯葡萄糖', '平板计数琼脂', '平板计数', '乳平板计数', '伊红美蓝', '沙氏葡萄糖',
  '沙氏琼脂', '沙氏', '营养琼脂', '营养肉汤', '麦康凯', '木糖赖氨酸', '脱氧胆盐',
  '四硫磺酸钠', '亚硒酸盐', '亚硫酸铋', '胰蛋白胨', '胰酪胨', '大豆酪蛋白',
  '硫乙醇酸盐', '脑心浸出液', '脑心浸液', '缓冲蛋白胨', '碱性蛋白胨', '亮绿乳糖',
  '煌绿乳糖', '肠道菌增菌', '月桂基', '三糖铁', '庖肉培养基', '结晶紫', '甘露醇',
  '羊血琼脂', '阪崎肠杆菌', '显色培养基', '琼脂', '肉汤',
  '吉布科', '吉博科', '赛默飞', '艾博抗', '西格玛', '武汉三鹰', '近岸蛋白', '同仁化学',
  '优级', '特级', '南美', '巴西', '澳洲', '北美', '国产', '进口',
  '无菌', '滤芯', '灭菌', '无酶', '冻存', '冻干', '现货', '原装',
  '试剂盒', '一抗', '二抗', '单抗', '多抗', '内参', '抗体', '抗原',
  '血清', '蛋白', '多肽', '酶标板', '微孔板', '离心管', '冻存管',
  '吸头', '枪头', '移液器', '移液枪', '滤器', '滤膜', '载玻片', '试管',
  '锥形瓶', '试剂瓶', '烧杯', '量筒', '质粒', '核酸', '电泳', '跑胶',
  '凝胶', '试剂', '耗材', '标准品', '抑制剂', '拮抗剂', '激动剂',
  '磷酸化', '荧光', '偶联', '标记', '纯化', '提取', '定量', '检测',
  '凋亡', '双抗', '胰酶', '基质胶', '支原体', '小鼠', '大鼠', '人源',
  '鼠源', '兔源', '山羊', '兔', '人', '鼠', '羊',
];

function buildCategoryTerms(): string[] {
  const terms: string[] = [];
  for (const category of productCategories) {
    terms.push(category.name);
    for (const sub of category.sub) {
      terms.push(sub.name);
      if (sub.child) {
        for (const child of sub.child) {
          terms.push(...child.split(/[/、]/).map((part) => part.trim()).filter(Boolean));
        }
      }
    }
  }
  return terms;
}

const CJK_ONLY_RE = /^[\u4e00-\u9fff]{2,}$/;

export const DOMAIN_CJK_TERMS: readonly string[] = (() => {
  const set = new Set<string>();
  const add = (value: string) => {
    const trimmed = value.trim();
    if (CJK_ONLY_RE.test(trimmed)) set.add(trimmed);
  };

  for (const term of EXTRA_CJK_TERMS) add(term);
  for (const term of buildCategoryTerms()) add(term);
  for (const group of ALL_CANONICAL_CONCEPTS) {
    for (const item of group.terms) add(item);
  }
  for (const key of Object.keys(ONE_WAY_CONCEPT_EXPANSIONS)) add(key);
  for (const [key, info] of Object.entries(brandDescriptions)) {
    add(key);
    add(info.name);
    for (const alias of info.aliases ?? []) add(alias);
  }

  return [...set].sort((a, b) => b.length - a.length || a.localeCompare(b));
})();

export interface ConceptLookupEntry {
  readonly id: string;
  readonly token: string;
  readonly kind: CanonicalConceptKind;
  readonly contextGated: boolean;
}

/**
 * Exact lowercase term -> canonical concepts (e.g. "pda" -> c_media_pda, "recombinant" -> c_tax_recombinant).
 */
export const TERM_TO_CONCEPTS: ReadonlyMap<string, readonly ConceptLookupEntry[]> = (() => {
  const map = new Map<string, ConceptLookupEntry[]>();
  const register = (rawTerm: string, entry: ConceptLookupEntry) => {
    const key = rawTerm.trim().toLowerCase();
    if (!key) return;
    const list = map.get(key) ?? [];
    if (!list.some((item) => item.id === entry.id)) {
      list.push(entry);
      map.set(key, list);
    }
  };

  for (const group of ALL_CANONICAL_CONCEPTS) {
    const gated = new Set((group.contextGatedTerms ?? []).map((t) => t.trim().toLowerCase()));
    const token = `c_${group.id}`;
    for (const term of group.terms) {
      const lower = term.trim().toLowerCase();
      const entry: ConceptLookupEntry = {
        id: group.id,
        token,
        kind: group.kind,
        contextGated: gated.has(lower),
      };
      register(term, entry);
      if (lower.includes('-')) {
        register(lower.replace(/-/g, ''), entry);
      }
    }
  }
  return map;
})();

/**
 * Multi-word Latin phrases and CJK terms that should be detected in running text
 * at index time and mapped to their canonical concept token (e.g. "Potato Dextrose" -> c_media_pda).
 */
export interface PhraseConceptMatcher {
  readonly phraseLower: string;
  readonly isAscii: boolean;
  readonly token: string;
  readonly kind: CanonicalConceptKind;
}

export const PHRASE_CONCEPT_MATCHERS: readonly PhraseConceptMatcher[] = (() => {
  const list: PhraseConceptMatcher[] = [];
  const seen = new Set<string>();
  for (const group of ALL_CANONICAL_CONCEPTS) {
    const token = `c_${group.id}`;
    const gated = new Set((group.contextGatedTerms ?? []).map((t) => t.trim().toLowerCase()));
    for (const term of group.terms) {
      const clean = term.trim();
      const lower = clean.toLowerCase();
      if (gated.has(lower)) continue;
      const isAscii = /^[\x00-\x7F]+$/.test(clean);
      const isCjkOrMixedPhrase = /[\u4e00-\u9fff]/.test(clean) && clean.length >= 2;
      const isMultiWordAscii = isAscii && /[\s-]/.test(clean);
      if (!isCjkOrMixedPhrase && !isMultiWordAscii) continue;
      const dedupeKey = `${lower}::${token}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      list.push({ phraseLower: lower, isAscii, token, kind: group.kind });
    }
  }
  return list.sort((a, b) => b.phraseLower.length - a.phraseLower.length);
})();

export const BOUNDED_MEDIA_ABBREVIATIONS: ReadonlySet<string> = (() => {
  const set = new Set<string>(['ypd', 'ypda', 'mrs']);
  for (const group of LAB_CONCEPT_GROUPS) {
    if (group.kind !== 'media') continue;
    for (const term of group.contextGatedTerms ?? []) {
      set.add(term.trim().toLowerCase());
    }
  }
  return set;
})();

export function isBoundedMediaAbbreviation(term: string): boolean {
  return BOUNDED_MEDIA_ABBREVIATIONS.has(term.trim().toLowerCase());
}

export function lookupCanonicalConcepts(term: string): readonly ConceptLookupEntry[] {
  return TERM_TO_CONCEPTS.get(term.trim().toLowerCase()) ?? [];
}
