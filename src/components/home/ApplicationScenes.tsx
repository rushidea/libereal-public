'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import Reveal from '@/components/home/Reveal';
import { scenes } from '@/data/scenes';
import { getSceneTheme } from '@/lib/scene-theme';
import { uiSurfaces } from '@/lib/ui-surfaces';

type HomeSceneCard = {
  slug: string;
  title: string;
  summary: string;
};

const BASE_SCENE_SLOT_COUNT = 3;
const WIDE_MOBILE_SCENE_SLOT_COUNT = 4;
const SCENE_IMAGE_SIZES = '(min-width: 1024px) 360px, (min-width: 740px) 50vw, 100vw';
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

const FEATURED_SCENES: HomeSceneCard[] = [
  {
    slug: 'elisa',
    title: 'ELISA',
    summary: '选试剂盒，做标准曲线，回算样本浓度。',
  },
  {
    slug: 'western-blot',
    title: 'Western Blot',
    summary: '查抗体、配转膜显影试剂，处理条带和背景问题。',
  },
  {
    slug: 'ihc',
    title: 'IHC 免疫组化',
    summary: '看组织切片中的蛋白定位，配置修复、显色和封片材料。',
  },
  {
    slug: 'small-animal-imaging',
    title: '小动物实验与成像',
    summary: '围绕动物模型、麻醉监测、活体成像采集和 ROI 定量组织实验材料。',
  },
  {
    slug: 'immunofluorescence',
    title: '免疫荧光',
    summary: '配一抗、荧光二抗和染色通道，减少串色和背景。',
  },
  {
    slug: 'flow-cytometry',
    title: '流式细胞术',
    summary: '准备样本，设计 panel，安排补偿、死活染和上机质控。',
  },
  {
    slug: 'molecular-biology',
    title: '分子生物学',
    summary: '处理核酸提取、PCR/qPCR、克隆构建和转染材料。',
  },
  {
    slug: 'magnetic-cell-separation',
    title: '免疫磁珠分选',
    summary: '判断正选、负选和去除法，准备流式或单细胞前样本。',
  },
  {
    slug: 'elispot-fluorospot',
    title: 'ELISpot / FluoroSpot',
    summary: '设计孔位和刺激条件，统计分泌反应细胞。',
  },
  {
    slug: 'single-cell-omics',
    title: '单细胞组学',
    summary: '控制解离质量、细胞活率和碎片比例，准备建库前样本。',
  },
  {
    slug: 'spatial-biology',
    title: '空间生物学',
    summary: '处理组织切片、预染定位、多重标记和图像配准。',
  },
  {
    slug: 'organoid-3d-culture',
    title: '类器官与 3D 细胞培养',
    summary: '配置 ECM、培养基和生长因子，管理传代、冻存和药筛。',
  },
  {
    slug: 'crispr-gene-editing',
    title: 'CRISPR 基因编辑',
    summary: '设计 sgRNA，安排递送、筛选、单克隆鉴定和功能验证。',
  },
  {
    slug: 'extracellular-vesicles',
    title: '细胞外囊泡研究',
    summary: '做 EV 分离富集、粒径浓度检测、marker 表征和污染控制。',
  },
  {
    slug: 'proteomics-mass-spec',
    title: '蛋白组学与质谱分析',
    summary: '准备蛋白样本，安排酶解脱盐、数据检索和候选蛋白验证。',
  },
];

const FEATURED_SCENE_SLUGS = new Set(FEATURED_SCENES.map((scene) => scene.slug));

const ALL_HOME_SCENES: HomeSceneCard[] = [
  ...FEATURED_SCENES,
  ...scenes
    .filter((scene) => !FEATURED_SCENE_SLUGS.has(scene.slug))
    .map((scene) => ({
      slug: scene.slug,
      title: scene.title,
      summary: scene.summary,
    })),
];

function SceneCard({ scene }: { scene: HomeSceneCard }) {
  const theme = getSceneTheme(scene.slug);

  return (
    <Link
      href={`/scenes/${scene.slug}`}
      className={`group scene-card-enter relative isolate flex aspect-[4/3] min-h-[210px] items-end overflow-hidden rounded-brand-lg border border-[var(--surface-border)] bg-slate-800 shadow-sm motion-safe:transition-shadow hover:shadow-md dark:bg-slate-900 sm:aspect-[5/4] ${uiSurfaces.focusRing}`}
    >
      <Image
        src={theme.heroIllustration ?? theme.heroImage}
        alt={`${scene.title} 应用场景`}
        fill
        loading="eager"
        sizes={SCENE_IMAGE_SIZES}
        className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.02]"
      />
      <div className="relative isolate w-full px-4 pb-4 pt-6 before:pointer-events-none before:absolute before:inset-x-0 before:-top-[42px] before:bottom-0 before:-z-10 before:bg-[linear-gradient(to_bottom,transparent,rgb(0_0_0_/_8%)_10px,rgb(0_0_0_/_24%)_28px,rgb(0_0_0_/_42%)_46px,rgb(0_0_0_/_56%)_66px,rgb(0_0_0_/_54%)_100%)] sm:px-5 sm:pb-5">
        <h3 className={`text-[18px] font-medium leading-[1.28] tracking-[-0.01em] !text-white ${uiSurfaces.headingBalance}`}>
          {scene.title}
        </h3>
        <p className="mt-1 max-w-md text-[length:var(--type-card-body)] font-normal leading-[1.55] !text-white">
          {scene.summary}
        </p>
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
          <div id="home-scene-cards" className="grid gap-4 min-[740px]:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: sceneSlotCount }, (_, offset) => {
              const scene = ALL_HOME_SCENES[(index + offset) % ALL_HOME_SCENES.length];
              return <SceneCard key={scene.slug} scene={scene} />;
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
