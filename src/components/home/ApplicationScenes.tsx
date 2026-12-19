'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import Reveal from '@/components/home/Reveal';
import { getSceneTheme } from '@/lib/scene-theme';
import { uiSurfaces } from '@/lib/ui-surfaces';

type HomeSceneCard = {
  slug: string;
  eyebrow: string;
  title: string;
  summary: string;
  tags: string[];
};

const BASE_SCENE_SLOT_COUNT = 3;
const WIDE_MOBILE_SCENE_SLOT_COUNT = 4;
const SCENE_IMAGE_SIZES = '(min-width: 1024px) 640px, (min-width: 740px) 50vw, 100vw';
const WIDE_MOBILE_MEDIA_QUERY = '(min-width: 740px) and (max-width: 1023px)';
const REDUCED_MOTION_MEDIA_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeToMedia(query: string, onChange: () => void) {
  const mediaQuery = window.matchMedia(query);
  mediaQuery.addEventListener('change', onChange);
  return () => mediaQuery.removeEventListener('change', onChange);
}

const subscribeToWideMobile = (onChange: () => void) => subscribeToMedia(WIDE_MOBILE_MEDIA_QUERY, onChange);
const subscribeToReducedMotion = (onChange: () => void) => subscribeToMedia(REDUCED_MOTION_MEDIA_QUERY, onChange);
const getWideMobileSnapshot = () => window.matchMedia(WIDE_MOBILE_MEDIA_QUERY).matches;
const getReducedMotionSnapshot = () => window.matchMedia(REDUCED_MOTION_MEDIA_QUERY).matches;
const getServerSnapshot = () => false;

const ALL_HOME_SCENES: HomeSceneCard[] = [
  { slug: 'elisa', eyebrow: '酶联免疫', title: '酶联免疫吸附', summary: '选择检测试剂，绘制标准曲线，定量分析样本浓度。', tags: ['检测试剂盒', '标准曲线', '浓度定量'] },
  { slug: 'western-blot', eyebrow: '蛋白检测', title: '蛋白免疫印迹', summary: '配置抗体与显影试剂，处理转膜、条带和背景问题。', tags: ['一抗二抗', '转膜显影', '条带排障'] },
  { slug: 'ihc', eyebrow: '组织病理', title: '免疫组化', summary: '观察组织切片中的蛋白定位，准备修复和显色材料。', tags: ['组织切片', '抗原修复', '显色封片'] },
  { slug: 'small-animal-imaging', eyebrow: '活体成像', title: '小动物实验与成像', summary: '围绕动物模型、麻醉监测和成像定量准备实验。', tags: ['动物模型', '麻醉监测', '定量分析'] },
  { slug: 'immunofluorescence', eyebrow: '显微成像', title: '免疫荧光', summary: '配置荧光抗体和染色通道，减少串色与背景。', tags: ['荧光二抗', '多色标记', '背景优化'] },
  { slug: 'flow-cytometry', eyebrow: '细胞分析', title: '流式细胞术', summary: '准备样本和多色配色，安排补偿与上机质控。', tags: ['多色配色', '荧光补偿', '上机质控'] },
  { slug: 'molecular-biology', eyebrow: '分子实验', title: '分子生物学', summary: '准备核酸提取、扩增定量、克隆和转染材料。', tags: ['核酸提取', '扩增定量', '克隆转染'] },
  { slug: 'magnetic-cell-separation', eyebrow: '细胞分选', title: '免疫磁珠分选', summary: '选择正选或负选方法，为后续实验准备细胞样本。', tags: ['正选分选', '负选富集', '样本制备'] },
  { slug: 'elispot-fluorospot', eyebrow: '分泌检测', title: '酶联免疫斑点', summary: '设计孔位和刺激条件，统计分泌反应细胞。', tags: ['孔位设计', '刺激培养', '斑点计数'] },
  { slug: 'single-cell-omics', eyebrow: '单细胞研究', title: '单细胞组学', summary: '控制组织解离质量和细胞活率，准备建库前样本。', tags: ['组织解离', '活率质控', '建库前处理'] },
  { slug: 'spatial-biology', eyebrow: '空间组学', title: '空间组学', summary: '处理组织切片、多重标记和图像配准。', tags: ['组织切片', '多重标记', '图像配准'] },
  { slug: 'organoid-3d-culture', eyebrow: '三维培养', title: '类器官与三维培养', summary: '配置基质和生长因子，安排培养、传代与药筛。', tags: ['基质胶', '生长因子', '传代药筛'] },
  { slug: 'crispr-gene-editing', eyebrow: '基因编辑', title: '靶向基因编辑', summary: '设计向导，安排递送筛选和单克隆验证。', tags: ['向导设计', '递送筛选', '单克隆验证'] },
  { slug: 'extracellular-vesicles', eyebrow: '囊泡研究', title: '细胞外囊泡研究', summary: '分离富集囊泡，检测粒径并表征标志物。', tags: ['分离富集', '粒径检测', '标志物表征'] },
  { slug: 'proteomics-mass-spec', eyebrow: '质谱蛋白组', title: '蛋白组学与质谱分析', summary: '准备蛋白酶解与肽段脱盐，验证候选蛋白。', tags: ['样本酶解', '肽段脱盐', '候选验证'] },
  { slug: 'viral-delivery-lnp', eyebrow: '病毒递送', title: '病毒包装与核酸递送', summary: '安排慢病毒与腺相关病毒包装纯化、脂质体纳米颗粒包封与滴度质控。', tags: ['病毒包装', '脂质递送', '滴度质控'] },
  { slug: 'protein-biophysics-tpd', eyebrow: '蛋白研究', title: '蛋白互作与靶向降解', summary: '开展亲和动力学测定、靶向蛋白降解验证、重组表达纯化与热位移分析。', tags: ['亲和动力学', '靶向降解', '纯化表征'] },
  { slug: 'cell-metabolism-death', eyebrow: '细胞代谢', title: '细胞代谢与死亡机制', summary: '评估线粒体能量代谢、铁死亡脂质过氧化、自噬流监测与细胞衰老表型。', tags: ['能量代谢', '铁死亡检测', '自噬与衰老'] },
  { slug: 'neuroscience-model-organisms', eyebrow: '神经模式', title: '神经科学与模式生物', summary: '覆盖原代神经培养、脑立体定位、脑片电生理以及斑马鱼与果蝇模式研究。', tags: ['原代神经', '脑片电生理', '斑马鱼果蝇'] },
  { slug: 'plant-biology', eyebrow: '植物实验', title: '植物分子与生理实验', summary: '配置原生质体转化、农杆菌叶片注射、多糖核酸提取与叶绿素荧光检测材料。', tags: ['原生质体', '农杆菌转化', '核酸抽提'] },
];

function SceneCard({ scene, featured }: { scene: HomeSceneCard; featured: boolean }) {
  const theme = getSceneTheme(scene.slug);
  return (
    <Link href={`/scenes/${scene.slug}`}
      data-light-tier="card"
      className={`group scene-card-enter flex min-w-0 overflow-hidden rounded-brand-lg border border-[var(--surface-border)] ${uiSurfaces.panel} ${uiSurfaces.lightCard} shadow-sm motion-safe:transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing} ${featured ? 'flex-col lg:row-span-2' : 'flex-row'}`}>
      <div className={`relative shrink-0 overflow-hidden bg-[var(--brand-color-bg-elevated)] dark:bg-[var(--brand-color-bg-layout)] ${featured ? 'aspect-[16/10] w-full' : 'min-h-[136px] w-2/5'}`}>
        <Image src={theme.heroIllustration ?? theme.heroImage} alt={`${scene.title} 应用场景`} fill loading="eager" sizes={SCENE_IMAGE_SIZES}
          className={`object-cover ${uiSurfaces.lightMedia} motion-safe:group-hover:scale-[1.02]`} />
      </div>
      <div className={`flex min-w-0 flex-1 flex-col p-4 sm:p-5 ${featured ? 'gap-2' : 'justify-center gap-1.5'}`}>
        <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>{scene.eyebrow}</p>
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText} ${uiSurfaces.headingBalance}`}>{scene.title}</h3>
        <p className={`text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${featured ? '' : 'line-clamp-2'} ${uiSurfaces.textSecondary}`}>{scene.summary}</p>
        {featured && <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{scene.tags.map((tag) => <span key={tag} className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>{tag}</span>)}</div>}
        <span className="mt-2 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)]">{featured ? '查看实验方案 →' : '查看 →'}</span>
      </div>
    </Link>
  );
}

const carouselControl = `inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`;

export default function ApplicationScenes() {
  const isWideMobile = useSyncExternalStore(subscribeToWideMobile, getWideMobileSnapshot, getServerSnapshot);
  const reducedMotion = useSyncExternalStore(subscribeToReducedMotion, getReducedMotionSnapshot, getServerSnapshot);
  const sceneSlotCount = isWideMobile ? WIDE_MOBILE_SCENE_SLOT_COUNT : BASE_SCENE_SLOT_COUNT;
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [index, setIndex] = useState(0);
  const preloadScenes = Array.from(new Set([
    (index + sceneSlotCount) % ALL_HOME_SCENES.length,
    (index + sceneSlotCount + 1) % ALL_HOME_SCENES.length,
    (index - 1 + ALL_HOME_SCENES.length) % ALL_HOME_SCENES.length,
  ])).map((sceneIndex) => ALL_HOME_SCENES[sceneIndex]);
  const move = useCallback((direction: number) => {
    setIndex((current) => (current + direction + ALL_HOME_SCENES.length) % ALL_HOME_SCENES.length);
  }, []);

  useEffect(() => {
    if (reducedMotion || paused || hovered || focused || ALL_HOME_SCENES.length <= sceneSlotCount) return;
    const timer = window.setInterval(() => move(1), 4200);
    return () => window.clearInterval(timer);
  }, [focused, hovered, move, paused, reducedMotion, sceneSlotCount]);

  return (
    <section id="application-scenes" className="scroll-mt-site-header px-4 py-12 sm:py-16">
      <Reveal className="mx-auto max-w-6xl">
        <HomeSectionHeader title="应用与场景" href="/scenes" linkLabel="全部场景" />
        <div
          className="relative"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setFocused(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
          }}
        >
          <div aria-hidden="true" className="pointer-events-none absolute -z-10 h-px w-px overflow-hidden opacity-0">
            {preloadScenes.map((scene) => {
              const theme = getSceneTheme(scene.slug);
              return (
                <Image
                  key={scene.slug}
                  src={theme.heroIllustration ?? theme.heroImage}
                  alt=""
                  fill
                  loading="eager"
                  sizes={SCENE_IMAGE_SIZES}
                />
              );
            })}
          </div>
          <div id="home-scene-cards" className="grid min-w-0 gap-4 min-[740px]:grid-cols-2 lg:grid-cols-[1.32fr_1fr] lg:grid-rows-2">
            {Array.from({ length: sceneSlotCount }, (_, offset) => {
              const scene = ALL_HOME_SCENES[(index + offset) % ALL_HOME_SCENES.length];
              return <SceneCard key={scene.slug} scene={scene} featured={offset === 0} />;
            })}
          </div>
          <div className="mt-2 flex justify-end gap-1">
            {!reducedMotion && (
              <button type="button" aria-controls="home-scene-cards" aria-label={paused ? '继续自动切换场景' : '暂停自动切换场景'} className={carouselControl} onClick={() => setPaused((current) => !current)}>
                {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
              </button>
            )}
            <button type="button" aria-controls="home-scene-cards" aria-label="上一个场景" className={carouselControl} onClick={() => move(-1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button type="button" aria-controls="home-scene-cards" aria-label="下一个场景" className={carouselControl} onClick={() => move(1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
