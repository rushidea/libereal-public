import type { Metadata } from 'next';
import AdaptiveHeaderWithProductSearch from '@/components/AdaptiveHeaderWithProductSearch';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import PublicToolsDirectory from '@/components/scenes/PublicToolsDirectory';
import ScenesDirectoryExplorer, {
  type SceneDirectoryGroup,
  type SceneDirectoryItem,
} from '@/components/scenes/ScenesDirectoryExplorer';
import SiteFooter from '@/components/SiteFooter';
import { scenes } from '@/data/scenes';
import { getSceneTheme } from '@/lib/scene-theme';
import { canonicalSiteUrl } from '@/lib/site-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = {
  title: '应用与场景',
  description: '按实验类型浏览工作流程、公共工具与采购支持，覆盖蛋白检测、细胞分析、基因编辑等科研场景。',
  alternates: {
    canonical: canonicalSiteUrl('/scenes'),
  },
};

const sceneGroups: SceneDirectoryGroup[] = [
  {
    id: 'protein-immuno',
    title: '蛋白与免疫检测',
    tabLabel: '蛋白免疫',
    slugs: ['western-blot', 'elisa', 'elispot-fluorospot', 'ihc', 'immunofluorescence'],
  },
  {
    id: 'cell-analysis',
    title: '细胞分析',
    tabLabel: '细胞分析',
    slugs: ['magnetic-cell-separation', 'flow-cytometry', 'single-cell-omics', 'extracellular-vesicles'],
  },
  {
    id: 'spatial-imaging',
    title: '空间与成像',
    tabLabel: '空间成像',
    slugs: ['spatial-biology', 'small-animal-imaging'],
  },
  {
    id: 'models-culture',
    title: '模型与培养',
    tabLabel: '模型培养',
    slugs: ['organoid-3d-culture'],
  },
  {
    id: 'gene-omics',
    title: '基因功能与组学',
    tabLabel: '基因与组学',
    slugs: ['crispr-gene-editing', 'proteomics-mass-spec'],
  },
  {
    id: 'molecular',
    title: '分子生物学',
    tabLabel: '分子生物学',
    slugs: ['molecular-biology'],
  },
];

const featuredSceneSlugs = ['western-blot', 'elisa', 'flow-cytometry', 'molecular-biology'];

export default function ScenesIndexPage() {
  const sceneItems: SceneDirectoryItem[] = scenes.map((scene) => {
    const theme = getSceneTheme(scene.slug);
    const workflowTitles = scene.workflow.map((step) => step.title);
    const searchText = [
      scene.slug,
      scene.title,
      scene.eyebrow,
      scene.summary,
      ...workflowTitles,
      ...scene.workflow.map((step) => step.description),
    ]
      .join(' ')
      .toLowerCase();

    return {
      slug: scene.slug,
      title: scene.title,
      eyebrow: scene.eyebrow,
      summary: scene.summary,
      imageSrc: theme.heroIllustration ?? theme.heroImage,
      workflowTitles,
      searchText,
    };
  });

  return (
    <div className={`min-h-screen ${uiSurfaces.servicePage}`}>
      <AdaptiveHeaderWithProductSearch showNav />
      <main className="mx-auto w-full max-w-6xl px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-12">
        <ScenesDirectoryExplorer
          scenes={sceneItems}
          groups={sceneGroups}
          featuredSlugs={featuredSceneSlugs}
        />

        <section
          id="public-tools"
          className={`mt-10 scroll-mt-site-header rounded-brand-lg p-4 sm:p-6 ${uiSurfaces.panel}`}
        >
          <HomeSectionHeader title="公共工具与分析软件" className="mb-4 sm:mb-5" />
          <PublicToolsDirectory />
        </section>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
