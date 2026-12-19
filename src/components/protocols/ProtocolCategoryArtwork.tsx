import Image from 'next/image';
import {
  PROTOCOL_CATEGORY_SLUGS,
  type ProtocolCategory,
  type ProtocolDisciplineGroupId,
} from '@/data/protocol-taxonomy';
import { uiSurfaces } from '@/lib/ui-surfaces';

const GROUP_DEFAULT_CATEGORY_SLUG: Readonly<Record<ProtocolDisciplineGroupId, string>> = {
  'cell-organoid': 'cell-culture',
  'molecular-viral': 'viral-delivery',
  'protein-immune': 'protein-research',
  'singlecell-metab': 'single-cell-analysis',
  'animal-plant': 'animal-model-organisms',
};

const CATEGORY_DESCRIPTIONS: Readonly<Record<ProtocolCategory, string>> = {
  分子生物学: '核酸抽提纯化、克隆突变、qRT-PCR、染色质靶向建库、精准基因编辑与超敏数字分子诊断。',
  细胞培养: '贴壁与悬浮细胞无菌传代、支原体防控、原代神经元与胶质细胞、多能干细胞、3D 类器官及微流控器官芯片。',
  蛋白检测: '标准与磷酸化 Western Blot、核质分级提取、非变性胶复合物分离及高灵敏凝胶染色质控。',
  蛋白研究: 'SPR / BLI 无标记结合动力学、靶向蛋白降解（PROTAC / 分子胶）、冷冻电镜制样、热转变分析与邻近标记互作组。',
  细胞成像: '石蜡与冰冻病理染色、mIHC / TSA 多色光谱成像、活细胞细胞器探针、高内涵表型分析、组织透明化与脑片膜片钳。',
  动物与模式生物: '大小鼠规范给药采血、经心灌注、皮下荷瘤与代谢炎症造模、脑立体定位手术，以及斑马鱼显微注射与果蝇遗传杂交。',
  细胞分析: '多色流式细胞表面与胞内细胞因子检测、EdU 点击化学增殖、细胞周期凋亡及免疫效应细胞杀伤评价。',
  细胞代谢: 'Seahorse XF 线粒体呼吸与糖酵解实测、自噬流双荧光追踪、线粒体膜电位活性氧、铁死亡及细胞衰老鉴定。',
  病毒与递送: 'rAAV 碘克沙醇梯度超离与滴度测定、腺病毒与慢病毒浓缩、体外转录修饰 mRNA 合成及 LNP 微流控包封质控。',
  单细胞分析: '单细胞与冻存组织单细胞核测序、空间转录组切片透化捕获、CITE-seq 表面蛋白联测及低 MOI 单细胞 CRISPR 筛选。',
  细胞分离: 'Ficoll / Percoll 密度梯度分离、原代 T 细胞磁珠激活与 CAR 转导、实体瘤含钙镁酶解及骨髓巨噬/树突状细胞诱导。',
  植物生物学: '拟南芥与本氏烟草叶肉原生质体 PEG 转化、农杆菌叶片注射与蘸花遗传转化、植物活体蛋白互作及 CTAB 核酸提取。',
  免疫检测: '双抗体夹心与间接法效价 ELISA、ELISPOT 单细胞斑点计数及流式微球 / 液相芯片高通量多因子联检。',
  细胞结构与功能: '荧光原位杂交（FISH）核酸空间定位与亚细胞器精细结构功能解析。',
  磁珠分选: '磁性激活细胞正选与无触碰负选富集高纯度高活率原代免疫细胞亚群。',
  放射免疫: '高灵敏放射性同位素竞争结合定量测定痕量激素、神经肽与生物活性小分子。',
};

export function getProtocolCategoryArtworkSrc(category: string): string | undefined {
  const slug = (PROTOCOL_CATEGORY_SLUGS as Readonly<Record<string, string>>)[category];
  return slug ? `/images/protocols/categories/${slug}.webp` : undefined;
}

export function getProtocolDisciplineArtworkSrc(
  groupId: ProtocolDisciplineGroupId,
): string {
  return `/images/protocols/categories/${GROUP_DEFAULT_CATEGORY_SLUG[groupId]}.webp`;
}

export function getProtocolCategoryDescription(category: string): string | undefined {
  return (CATEGORY_DESCRIPTIONS as Readonly<Record<string, string>>)[category];
}

/**
 * Desktop-only (>=640px) editorial banner when viewing a filtered discipline group or category.
 * Hidden on mobile (<640px) so protocol cards remain immediately visible above the fold.
 */
export function ProtocolListCategoryBanner({
  title,
  description,
  artworkSrc,
}: {
  title: string;
  description: string;
  artworkSrc: string;
}) {
  return (
    <div className="mb-5 hidden sm:block">
      <div
        className={`relative isolate overflow-hidden rounded-[var(--brand-border-radius-lg)] px-6 py-5 ${uiSurfaces.panel}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-[52%] select-none mix-blend-multiply [mask-image:linear-gradient(to_right,transparent_0%,rgba(0,0,0,0.45)_28%,black_72%)] dark:mix-blend-screen"
        >
          <Image
            src={artworkSrc}
            alt=""
            fill
            unoptimized
            className="research-topic-hero-image object-cover object-right"
          />
        </div>
        <div className="relative max-w-[60%]">
          <h2
            className={`text-[length:var(--type-section)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] ${uiSurfaces.titleText}`}
          >
            {title}
          </h2>
          <p
            className={`mt-1.5 text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}
          >
            {description}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Subtle right-aligned editorial illustration backdrop inside the Protocol Detail header card.
 */
export function ProtocolDetailHeroBackdrop({ category }: { category: string }) {
  const artworkSrc = getProtocolCategoryArtworkSrc(category);
  if (!artworkSrc) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 right-0 hidden w-[46%] select-none mix-blend-multiply [mask-image:linear-gradient(to_right,transparent_0%,rgba(0,0,0,0.32)_36%,rgba(0,0,0,0.88)_86%)] dark:mix-blend-screen sm:block"
    >
      <Image
        src={artworkSrc}
        alt=""
        fill
        unoptimized
        className="research-topic-hero-image object-cover object-right"
      />
    </div>
  );
}
