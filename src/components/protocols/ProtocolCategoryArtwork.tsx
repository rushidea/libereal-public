import Image from 'next/image';
import { ArrowRight } from 'lucide-react';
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

export function getProtocolCategoryPrintArtworkSrc(category: string): string | undefined {
  const slug = (PROTOCOL_CATEGORY_SLUGS as Readonly<Record<string, string>>)[category];
  return slug ? `/images/protocols/categories/${slug}-print.jpg` : undefined;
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
 * Editorial header strip for each discipline section on the default /protocols curated view.
 * Visible on both mobile portrait (<640px) and desktop (>=640px) with non-overlapping right artwork.
 */
export function ProtocolCuratedGroupHeader({
  headingId,
  label,
  description,
  artworkSrc,
  onSelectGroup,
}: {
  headingId: string;
  label: string;
  description: string;
  artworkSrc: string;
  onSelectGroup: () => void;
}) {
  return (
    <div
      data-print-hide="true"
      className={`relative isolate mb-3.5 overflow-hidden rounded-[var(--brand-border-radius-lg)] px-4 py-3.5 sm:mb-4 sm:px-5 sm:py-4 ${uiSurfaces.panel}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-[46%] select-none mix-blend-multiply [mask-image:linear-gradient(to_right,transparent_0%,rgba(0,0,0,0.55)_26%,black_70%)] dark:mix-blend-screen sm:w-[44%]"
      >
        <Image
          src={artworkSrc}
          alt=""
          fill
          unoptimized
          className="protocol-editorial-art-img object-cover object-right"
        />
      </div>

      <div className="relative flex items-center justify-between gap-3">
        <div className="min-w-0 max-w-[62%] sm:max-w-[60%]">
          <h2
            id={headingId}
            className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
          >
            {label}
          </h2>
          <p
            className={`mt-1 line-clamp-1 text-[length:var(--type-meta)] sm:line-clamp-none sm:text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}
          >
            {description}
          </p>
        </div>

        <button
          type="button"
          onClick={onSelectGroup}
          className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)]/90 px-3 text-[length:var(--type-card-button)] font-medium backdrop-blur-[4px] transition-colors hover:border-[var(--brand-color-primary-border-hover)] sm:min-h-[36px] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
        >
          <span>查看本组方案</span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * Responsive editorial banner when viewing a filtered discipline group or category.
 * Compact on mobile portrait (<640px) so both the illustration and protocol cards remain visible.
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
    <div data-print-hide="true" className="mb-4 sm:mb-5">
      <div
        className={`relative isolate overflow-hidden rounded-[var(--brand-border-radius-lg)] px-4 py-3.5 sm:px-6 sm:py-5 ${uiSurfaces.panel}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-[48%] select-none mix-blend-multiply [mask-image:linear-gradient(to_right,transparent_0%,rgba(0,0,0,0.55)_26%,black_72%)] dark:mix-blend-screen sm:w-[50%]"
        >
          <Image
            src={artworkSrc}
            alt=""
            fill
            unoptimized
            className="protocol-editorial-art-img object-cover object-right"
          />
        </div>
        <div className="relative max-w-[58%] sm:max-w-[58%]">
          <h2
            className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}
          >
            {title}
          </h2>
          <p
            className={`mt-1 line-clamp-2 text-[length:var(--type-meta)] leading-[1.5] sm:mt-1.5 sm:line-clamp-none sm:text-[length:var(--type-card-body)] sm:leading-[1.55] ${uiSurfaces.textSecondary}`}
          >
            {description}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Mobile-portrait top illustration strip (<640px) so narrow screens display the full artwork
 * cleanly above the title without colliding with body copy; hidden during printing.
 */
export function ProtocolDetailMobileBanner({ category }: { category: string }) {
  const artworkSrc = getProtocolCategoryArtworkSrc(category);
  if (!artworkSrc) return null;

  return (
    <div
      data-print-hide="true"
      aria-hidden="true"
      className="relative -mx-5 -mt-5 mb-4 h-28 overflow-hidden border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] sm:hidden print:hidden"
    >
      <div className="pointer-events-none absolute inset-0 select-none mix-blend-multiply dark:mix-blend-screen">
        <Image
          src={artworkSrc}
          alt=""
          fill
          unoptimized
          className="protocol-editorial-art-img object-cover object-right"
        />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[var(--brand-color-bg-container)]/50 to-transparent" />
    </div>
  );
}

/**
 * Desktop (>=640px) and Print right-aligned editorial illustration inside the Protocol Detail header card.
 * Separates the screen WebP layer (which uses CSS mask-image + mix-blend-mode) from a pure baseline-sRGB
 * white-paper JPEG print layer so iOS Safari / AirPrint PDF generation never flattens a masked/blended
 * layer into a solid black rectangle.
 */
export function ProtocolDetailHeroBackdrop({ category }: { category: string }) {
  const artworkSrc = getProtocolCategoryArtworkSrc(category);
  const printArtworkSrc = getProtocolCategoryPrintArtworkSrc(category);
  if (!artworkSrc || !printArtworkSrc) return null;

  return (
    <>
      <div
        data-print-hide="true"
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-[40%] select-none mix-blend-multiply [mask-image:linear-gradient(to_right,transparent_0%,rgba(0,0,0,0.45)_32%,rgba(0,0,0,0.92)_84%)] dark:mix-blend-screen sm:block print:hidden"
      >
        <Image
          src={artworkSrc}
          alt=""
          fill
          unoptimized
          className="protocol-editorial-art-img object-cover object-right"
        />
      </div>

      <div
        data-print-artwork="true"
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 h-px w-px overflow-hidden opacity-0 select-none print:inset-y-0 print:right-0 print:h-auto print:w-[38%] print:opacity-100"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={printArtworkSrc}
          alt=""
          width={800}
          height={450}
          loading="eager"
          decoding="sync"
          className="h-full w-full object-cover object-right"
        />
      </div>
    </>
  );
}
