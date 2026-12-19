import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ApplicationScenes from '@/components/home/ApplicationScenes';

vi.mock('@/lib/scene-theme', () => ({
  getSceneTheme: (slug: string) => ({ heroImage: `/synthetic-scenes/${slug}.png` }),
}));

function mockMatchMedia({ wide = false, reduced = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduced : wide,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
    onchange: null,
  }));
}

function visibleImages(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLImageElement>('#home-scene-cards img'));
}

describe('homepage application scenes', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    { wide: false, slots: 3 },
    { wide: true, slots: 4 },
  ])('eagerly loads visible and adjacent images with $slots visible cards', ({ wide, slots }) => {
    mockMatchMedia({ wide });
    const { container } = render(<ApplicationScenes />);
    const images = visibleImages(container);
    expect(images).toHaveLength(slots);
    images.forEach((image) => {
      expect(image).toHaveAttribute('loading', 'eager');
      expect(image).toHaveAttribute('sizes', '(min-width: 1024px) 640px, (min-width: 740px) 50vw, 100vw');
      expect(image).toHaveAttribute('data-nimg', 'fill');
      expect(image.parentElement).toHaveClass('bg-[var(--brand-color-bg-elevated)]', 'dark:bg-[var(--brand-color-bg-layout)]');
      expect(image.parentElement?.children).toHaveLength(1);
    });

    const preloadContainer = container.querySelector<HTMLElement>('div[aria-hidden="true"].pointer-events-none');
    expect(preloadContainer).not.toBeNull();
    expect(preloadContainer).toHaveClass('absolute', '-z-10', 'h-px', 'w-px', 'overflow-hidden', 'opacity-0');
    expect(preloadContainer).not.toHaveAttribute('hidden');
    expect(preloadContainer?.style.display).not.toBe('none');
    const preloads = Array.from(preloadContainer!.querySelectorAll('img'));
    expect(preloads).toHaveLength(3);
    preloads.forEach((image) => {
      expect(image).toHaveAttribute('alt', '');
      expect(image).toHaveAttribute('loading', 'eager');
      expect(image).toHaveAttribute('sizes', '(min-width: 1024px) 640px, (min-width: 740px) 50vw, 100vw');
      expect(image).toHaveAttribute('data-nimg', 'fill');
    });
    const initiallyPreloaded = preloads.map((image) => image.getAttribute('src'));

    fireEvent.click(screen.getByRole('button', { name: '下一个场景' }));
    expect(visibleImages(container)[slots - 1]).toHaveAttribute('src', initiallyPreloaded[0]);
    fireEvent.click(screen.getByRole('button', { name: '下一个场景' }));
    expect(visibleImages(container)[slots - 1]).toHaveAttribute('src', initiallyPreloaded[1]);
    for (let i = 0; i < 3; i += 1) fireEvent.click(screen.getByRole('button', { name: '上一个场景' }));
    expect(visibleImages(container)[0]).toHaveAttribute('src', initiallyPreloaded[2]);
  });

  it('uses a featured photo and two side cards with Chinese copy and the requested routes', () => {
    mockMatchMedia();
    const { container } = render(<ApplicationScenes />);
    const grid = container.querySelector('#home-scene-cards')!;
    expect(grid).toHaveClass('min-[740px]:grid-cols-2', 'lg:grid-cols-[1.32fr_1fr]', 'lg:grid-rows-2');
    const cards = Array.from(grid.querySelectorAll('a'));
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveClass('lg:row-span-2', 'flex-col');
    expect(cards[0].querySelector('img')?.parentElement).toHaveClass('aspect-[16/10]');
    expect(cards[1]).toHaveClass('flex-row');
    expect(cards[2]).toHaveClass('flex-row');
    expect(cards[0]).toHaveAttribute('href', '/scenes/elisa');
    expect(cards[0]).toHaveTextContent('酶联免疫吸附');
    expect(cards[0]).toHaveTextContent('标准曲线');
    expect(cards[0]).toHaveTextContent('查看实验方案 →');
    expect(cards[1]).toHaveTextContent('蛋白免疫印迹');
    expect(cards[1].querySelector('p.line-clamp-2')).not.toBeNull();
    expect(cards[1]).toHaveTextContent('查看 →');
    expect(grid.textContent).not.toMatch(/[A-Za-z]/);
    expect(grid.querySelector('[class*="gradient"]')).toBeNull();
  });

  it('cycles exactly the 20 requested scenes with Chinese copy', () => {
    mockMatchMedia();
    const { container } = render(<ApplicationScenes />);
    const expected = [
      ['elisa', '酶联免疫', '酶联免疫吸附', '选择检测试剂，绘制标准曲线，定量分析样本浓度。', '检测试剂盒', '标准曲线', '浓度定量'],
      ['western-blot', '蛋白检测', '蛋白免疫印迹', '配置抗体与显影试剂，处理转膜、条带和背景问题。', '一抗二抗', '转膜显影', '条带排障'],
      ['ihc', '组织病理', '免疫组化', '观察组织切片中的蛋白定位，准备修复和显色材料。', '组织切片', '抗原修复', '显色封片'],
      ['small-animal-imaging', '活体成像', '小动物实验与成像', '围绕动物模型、麻醉监测和成像定量准备实验。', '动物模型', '麻醉监测', '定量分析'],
      ['immunofluorescence', '显微成像', '免疫荧光', '配置荧光抗体和染色通道，减少串色与背景。', '荧光二抗', '多色标记', '背景优化'],
      ['flow-cytometry', '细胞分析', '流式细胞术', '准备样本和多色配色，安排补偿与上机质控。', '多色配色', '荧光补偿', '上机质控'],
      ['molecular-biology', '分子实验', '分子生物学', '准备核酸提取、扩增定量、克隆和转染材料。', '核酸提取', '扩增定量', '克隆转染'],
      ['magnetic-cell-separation', '细胞分选', '免疫磁珠分选', '选择正选或负选方法，为后续实验准备细胞样本。', '正选分选', '负选富集', '样本制备'],
      ['elispot-fluorospot', '分泌检测', '酶联免疫斑点', '设计孔位和刺激条件，统计分泌反应细胞。', '孔位设计', '刺激培养', '斑点计数'],
      ['single-cell-omics', '单细胞研究', '单细胞组学', '控制组织解离质量和细胞活率，准备建库前样本。', '组织解离', '活率质控', '建库前处理'],
      ['spatial-biology', '空间组学', '空间组学', '处理组织切片、多重标记和图像配准。', '组织切片', '多重标记', '图像配准'],
      ['organoid-3d-culture', '三维培养', '类器官与三维培养', '配置基质和生长因子，安排培养、传代与药筛。', '基质胶', '生长因子', '传代药筛'],
      ['crispr-gene-editing', '基因编辑', '靶向基因编辑', '设计向导，安排递送筛选和单克隆验证。', '向导设计', '递送筛选', '单克隆验证'],
      ['extracellular-vesicles', '囊泡研究', '细胞外囊泡研究', '分离富集囊泡，检测粒径并表征标志物。', '分离富集', '粒径检测', '标志物表征'],
      ['proteomics-mass-spec', '质谱蛋白组', '蛋白组学与质谱分析', '准备蛋白酶解与肽段脱盐，验证候选蛋白。', '样本酶解', '肽段脱盐', '候选验证'],
      ['viral-delivery-lnp', '病毒递送', '病毒包装与核酸递送', '安排慢病毒与腺相关病毒包装纯化、脂质体纳米颗粒包封与滴度质控。', '病毒包装', '脂质递送', '滴度质控'],
      ['protein-biophysics-tpd', '蛋白研究', '蛋白互作与靶向降解', '开展亲和动力学测定、靶向蛋白降解验证、重组表达纯化与热位移分析。', '亲和动力学', '靶向降解', '纯化表征'],
      ['cell-metabolism-death', '细胞代谢', '细胞代谢与死亡机制', '评估线粒体能量代谢、铁死亡脂质过氧化、自噬流监测与细胞衰老表型。', '能量代谢', '铁死亡检测', '自噬与衰老'],
      ['neuroscience-model-organisms', '神经模式', '神经科学与模式生物', '覆盖原代神经培养、脑立体定位、脑片电生理以及斑马鱼与果蝇模式研究。', '原代神经', '脑片电生理', '斑马鱼果蝇'],
      ['plant-biology', '植物实验', '植物分子与生理实验', '配置原生质体转化、农杆菌叶片注射、多糖核酸提取与叶绿素荧光检测材料。', '原生质体', '农杆菌转化', '核酸抽提'],
    ];
    const grid = container.querySelector('#home-scene-cards')!;
    const nextScene = screen.getByRole('button', { name: '下一个场景' });

    expected.forEach(([slug, eyebrow, title, summary, ...tags]) => {
      const featured = grid.querySelector('a')!;
      expect(featured).toHaveAttribute('href', `/scenes/${slug}`);
      const card = within(featured);
      expect(card.getByRole('heading', { name: title })).toBeInTheDocument();
      expect(card.getByText(eyebrow, { selector: 'p' })).toBeInTheDocument();
      expect(card.getByText(summary, { selector: 'p' })).toBeInTheDocument();
      tags.forEach((tag) => expect(card.getByText(tag, { selector: 'span' })).toBeInTheDocument());
      expect(grid.textContent).not.toMatch(/[A-Za-z]/);
      fireEvent.click(nextScene);
    });
    expect(grid.querySelector('a')).toHaveAttribute('href', '/scenes/elisa');
  });

  it('stops automatic movement for reduced motion while keeping manual controls', () => {
    vi.useFakeTimers();
    mockMatchMedia({ reduced: true });
    const { container } = render(<ApplicationScenes />);
    const firstImage = visibleImages(container)[0].getAttribute('src');
    expect(screen.queryByRole('button', { name: /自动切换场景/ })).toBeNull();
    expect(visibleImages(container)[0].closest('a')).toHaveClass('motion-safe:transition-colors');
    expect(visibleImages(container)[0]).toHaveClass('libereal-light-media', 'motion-safe:group-hover:scale-[1.02]');

    act(() => { vi.advanceTimersByTime(10_000); });
    expect(visibleImages(container)[0]).toHaveAttribute('src', firstImage);
    fireEvent.click(screen.getByRole('button', { name: '下一个场景' }));
    const movedImage = visibleImages(container)[0].getAttribute('src');
    expect(movedImage).not.toBe(firstImage);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(visibleImages(container)[0]).toHaveAttribute('src', movedImage);
  });

  it('pauses automatic movement on pointer hover and keyboard focus', () => {
    vi.useFakeTimers();
    mockMatchMedia();
    const { container } = render(<ApplicationScenes />);
    const carousel = container.querySelector('#home-scene-cards')!.parentElement!;
    const first = visibleImages(container)[0].getAttribute('src');
    fireEvent.mouseEnter(carousel);
    act(() => { vi.advanceTimersByTime(8400); });
    expect(visibleImages(container)[0]).toHaveAttribute('src', first);
    fireEvent.mouseLeave(carousel);
    const control = screen.getByRole('button', { name: '下一个场景' });
    fireEvent.focus(control);
    act(() => { vi.advanceTimersByTime(8400); });
    expect(visibleImages(container)[0]).toHaveAttribute('src', first);
    fireEvent.blur(control, { relatedTarget: null });
    act(() => { vi.advanceTimersByTime(4200); });
    expect(visibleImages(container)[0]).not.toHaveAttribute('src', first);
  });

  it('keeps automatic movement and the pause control available without reduced motion', () => {
    vi.useFakeTimers();
    mockMatchMedia();
    const { container } = render(<ApplicationScenes />);
    const firstImage = visibleImages(container)[0].getAttribute('src');
    act(() => { vi.advanceTimersByTime(4200); });
    const movedImage = visibleImages(container)[0].getAttribute('src');
    expect(movedImage).not.toBe(firstImage);
    fireEvent.click(screen.getByRole('button', { name: '暂停自动切换场景' }));
    expect(screen.getByRole('button', { name: '继续自动切换场景' })).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(8400); });
    expect(visibleImages(container)[0]).toHaveAttribute('src', movedImage);
  });
});
