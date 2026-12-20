import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProductDetailClient from '@/app/products/[id]/ProductDetailClient';
import ProductCard from '@/components/ProductCard';
import ProductListGroup from '@/components/ProductListGroup';
import { ProductEditorDrawer } from '@/components/admin/products/ProductEditorDrawer';
import { deriveApplicationImageContext, resolveProductImageForContext } from '@/lib/product-application-images';
import { mergeProductReferenceImages, type ProductReferenceImage } from '@/lib/product-reference-images';
import { getFallbackProductImageUrl } from '@/lib/productImage';
import type { Product } from '@/types/Product';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('@/context/CartContext', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/context/CartContext')>(),
  useCart: () => ({ addItem: vi.fn(), removeItem: vi.fn(), addQuickOrderItem: vi.fn(), isInCart: () => false, items: [] }),
}));
vi.mock('@/context/CompareContext', () => ({ useCompare: () => ({ addToCompare: vi.fn(), isInCompare: () => false }) }));
vi.mock('@/context/WishlistContext', () => ({ useWishlist: () => ({ isInWishlist: () => false, addToWishlist: vi.fn(), toggleWishlist: vi.fn() }) }));
vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));

const product: Product = {
  id: 'fixture-antibody', brand: 'Synthetic Imaging', catalogNumber: 'FIXTURE-IMG', name: 'Synthetic antibody',
  category: '一抗', imageUrl: 'https://images.example.invalid/packshot.webp', inStock: true,
};
const wb1 = { url: 'https://images.example.invalid/wb-1.png', application: 'Western Blot', caption: 'Fixture WB panel A.' };
const wb2 = { url: 'https://images.example.invalid/wb-2.png', application: 'WB', caption: 'Fixture WB panel B.' };
const flow = { url: 'https://images.example.invalid/flow.png', application: 'Flow Cytometry', caption: 'Fixture flow panel.' };
const referenceImages: ProductReferenceImage[] = [wb1, flow, wb2, { url: product.imageUrl! }];
const productActions = { onAddToCart: vi.fn(), onRemoveFromCart: vi.fn() };
const detailProps = { product, variants: [], related: [] };

afterEach(cleanup);

describe('application images in the catalog', () => {
  it('uses the display image and carries the selected application on both details links', () => {
    const view = render(<ProductCard {...productActions} isInCart={false} activeApplication="Flow Cytometry"
      product={{ ...product, displayImageUrl: flow.url, displayImageApplication: flow.application }} />);
    const detailHref = '/products/FIXTURE-IMG?brand=Synthetic%20Imaging&app=Flow%20Cytometry';
    const img = screen.getByRole('img');
    expect(img).toHaveAttribute('src', flow.url);
    expect(img.closest('a')).toHaveAttribute('href', detailHref);
    expect(screen.getByRole('link', { name: product.name })).toHaveAttribute('href', detailHref);
    expect(screen.getByText('流式')).toHaveClass('bottom-2', 'right-2', 'truncate', 'max-w-[52%]', 'bg-[var(--surface-media-scrim)]', 'text-[var(--text-on-media)]');
    expect(screen.getByText(product.brand)).toHaveClass('max-w-[calc(48%-1.5rem)]');

    view.rerender(<ProductCard {...productActions} isInCart={false} activeApplication="WB"
      product={{ ...product, displayImageUrl: wb1.url, displayImageApplication: 'WB' }} />);
    expect(screen.getByRole('img')).toHaveAttribute('src', wb1.url);
    expect(screen.getByText('WB')).toBeVisible();
  });

  it('labels an Option A fallback with the actual image application and clears the label on load error', () => {
    render(<ProductCard {...productActions} isInCart={false} activeApplication="WB"
      product={{ ...product, displayImageUrl: flow.url, displayImageApplication: flow.application }} />);
    expect(screen.getByText('流式')).toBeVisible();
    expect(screen.queryByText('WB')).toBeNull();
    expect(screen.getByRole('link', { name: product.name })).toHaveAttribute('href', '/products/FIXTURE-IMG?brand=Synthetic%20Imaging&app=WB');

    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByRole('img')).toHaveAttribute('src', product.imageUrl);
    expect(screen.queryByText('流式')).toBeNull();
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByRole('img').getAttribute('src')).toContain(encodeURIComponent(getFallbackProductImageUrl(product)!));
  });

  it('passes the selected application through the list view', () => {
    render(<ProductListGroup {...productActions} title="Synthetic group" showHeader={false} products={[product]}
      isInCart={() => false} activeApplication="IF/ICC" />);
    expect(screen.getByRole('link', { name: product.name })).toHaveAttribute('href', '/products/FIXTURE-IMG?brand=Synthetic%20Imaging&app=IF%2FICC');
  });

  it('renders the list thumbnail and clears its application label when the image falls back', () => {
    render(<ProductListGroup {...productActions} title="Synthetic group" showHeader={false}
      products={[{ ...product, displayImageUrl: flow.url, displayImageApplication: flow.application }]}
      isInCart={() => false} activeApplication="Flow Cytometry" />);
    expect(screen.getByRole('img')).toHaveAttribute('src', flow.url);
    expect(screen.getByText('流式')).toBeVisible();
    expect(screen.getByRole('img').parentElement).toHaveClass('aspect-[4/3]');

    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByRole('img')).toHaveAttribute('src', product.imageUrl);
    expect(screen.queryByText('流式')).toBeNull();
    fireEvent.error(screen.getByRole('img'));
    expect(screen.getByRole('img').getAttribute('src')).toContain(encodeURIComponent(getFallbackProductImageUrl(product)!));
  });

  it.each([
    {
      context: { applications: ['WB', 'Flow Cytometry'] },
      firstImage: { ...wb1, application: 'Simple Western' },
      matchedImage: flow,
      tab: '流式',
    },
    {
      context: { applications: ['IHC-P'] },
      firstImage: { ...wb1, application: 'IHC-Fr' },
      matchedImage: { ...wb2, application: 'IHC' },
      tab: 'IHC',
    },
    {
      context: { keyword: 'ChIP和IP抗体' },
      firstImage: { ...wb1, application: 'ChIP-seq' },
      matchedImage: { ...wb2, application: 'IP' },
      tab: 'IP',
    },
  ])('keeps the $tab image application from catalog results through to the detail gallery', ({ context, firstImage, matchedImage, tab }) => {
    const images = [firstImage, matchedImage];
    const activeApplication = deriveApplicationImageContext(context);
    const { displayImageUrl, displayImageApplication } = resolveProductImageForContext({ ...product, images }, context);
    const listed = { ...product, displayImageUrl, displayImageApplication };
    const catalog = render(<>
      <ProductCard {...productActions} product={listed} isInCart={false} activeApplication={activeApplication} />
      <ProductListGroup {...productActions} products={[listed]} title="Synthetic group" showHeader={false}
        isInCart={() => false} activeApplication={activeApplication} />
    </>);

    const imagesShown = screen.getAllByRole('img');
    expect(imagesShown.map((image) => image.getAttribute('src'))).toEqual([matchedImage.url, matchedImage.url]);
    const links = [...screen.getAllByRole('link', { name: product.name }), imagesShown[0].closest('a')];
    const applications = links.map((link) => new URL(link?.getAttribute('href') ?? '', 'https://catalog.example.invalid').searchParams.get('app'));
    expect(applications).toEqual(Array(3).fill(matchedImage.application));
    catalog.unmount();

    render(<ProductDetailClient {...detailProps} referenceImages={mergeProductReferenceImages(product.imageUrl, images)}
      initialApplication={applications[0] ?? undefined} />);
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(tab);
    const gallery = within(screen.getByRole('region', { name: '实验验证图' }));
    expect(gallery.getByRole('img')).toHaveAttribute('src', matchedImage.url);
  });
});

describe('product reference gallery', () => {
  it('preserves metadata for matching legacy URLs and retains numbered siblings', () => {
    const publicRoot = join(process.env.LIBEREAL_TEST_DB_DIR!, 'public-fixture');
    mkdirSync(join(publicRoot, 'images'), { recursive: true });
    for (const filename of ['sample.webp', 'sample-2.webp']) writeFileSync(join(publicRoot, 'images', filename), 'fixture');
    const applicationImage = { url: '/images/sample.webp', application: 'WB', applicationRaw: 'Western Blot', kind: 'validation', caption: 'Fixture panel.' };
    expect(mergeProductReferenceImages(applicationImage.url, [
      applicationImage,
      { url: ` ${applicationImage.url} `, caption: 'Duplicate caption' },
      { url: 'https://images.example.invalid/products/sample' },
    ], publicRoot)).toEqual([applicationImage, { url: '/images/sample-2.webp' }]);
  });

  it('preselects a normalized application and filters thumbnails without inventory counts', () => {
    render(<ProductDetailClient {...detailProps} referenceImages={referenceImages} initialApplication="FACS" />);
    const gallery = screen.getByRole('region', { name: '实验验证图' });
    const tabs = within(gallery).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['全部', 'WB', '流式']);
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    for (const tab of tabs) expect(tab).toHaveClass('min-h-[44px]');
    expect(gallery).not.toHaveTextContent(/共\s*\d+\s*张|WB\s*[（(]/);

    const thumbnails = () => within(screen.getByRole('tabpanel')).getAllByRole('img');
    expect(thumbnails().map((image) => image.getAttribute('alt'))).toEqual([flow.caption]);
    fireEvent.click(tabs[1]);
    expect(thumbnails().map((image) => image.getAttribute('alt'))).toEqual([wb1.caption, wb2.caption]);
    fireEvent.keyDown(tabs[1], { key: 'Home' });
    expect(tabs[0]).toHaveFocus();
    expect(thumbnails()).toHaveLength(4);
  });

  it.each([
    { requested: 'IHC-P', expected: 'IHC-P' },
    { requested: 'IHC-Fr', expected: 'IHC' },
    { requested: 'IP', expected: '全部' },
  ])('selects $expected when opened with $requested', ({ requested, expected }) => {
    render(<ProductDetailClient {...detailProps} referenceImages={[
      { ...wb1, application: 'IHC' }, { ...flow, application: 'IHC-P' },
    ]} initialApplication={requested} />);
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(expected);
  });

  it('uses family priority even when the preferred gallery tab comes later', () => {
    render(<ProductDetailClient {...detailProps} referenceImages={[
      { ...wb1, application: 'IHC-Fr' }, { ...flow, application: 'IHC' },
    ]} initialApplication="IHC-P" />);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('IHC');
  });

  it('shows the full caption and navigates only within the selected application', () => {
    render(<ProductDetailClient {...detailProps} referenceImages={referenceImages} initialApplication="WB" />);
    fireEvent.click(screen.getByRole('button', { name: `查看大图：${wb1.caption}` }));
    const dialog = screen.getByRole('dialog', { name: `${product.name} 参考图预览` });
    expect(within(dialog).getByText('WB')).toBeVisible();
    expect(within(dialog).getByText(wb1.caption)).toBeVisible();
    expect(within(dialog).getByRole('img')).toHaveAttribute('alt', wb1.caption);

    fireEvent.click(within(dialog).getByRole('button', { name: '下一张参考图' }));
    expect(within(dialog).getByText(wb2.caption)).toBeVisible();
    fireEvent.keyDown(within(dialog).getByRole('button', { name: '关闭大图' }), { key: 'ArrowRight' });
    expect(within(dialog).getByText(wb1.caption)).toBeVisible();
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(within(dialog).getByText(wb2.caption)).toBeVisible();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: `查看大图：${wb1.caption}` }));
    fireEvent.click(screen.getByRole('tab', { name: '流式' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `查看大图：${flow.caption}` }));
    const flowDialog = within(screen.getByRole('dialog'));
    expect(flowDialog.getByText(flow.caption)).toBeVisible();
    expect(flowDialog.queryByRole('button', { name: '下一张参考图' })).toBeNull();
  });

  it('keeps legacy image URLs visible without application tabs', () => {
    render(<ProductDetailClient {...detailProps} referenceImages={[wb1.url, flow.url]} initialApplication="WB" />);
    const gallery = within(screen.getByRole('region', { name: '实验验证图' }));
    expect(gallery.queryByRole('tablist')).toBeNull();
    expect(gallery.getAllByRole('img').map((image) => image.getAttribute('src'))).toEqual([wb1.url, flow.url]);
  });
});

describe('admin image editor', () => {
  it('adds, edits, reorders and removes image rows before saving with the product', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ProductEditorDrawer meta={{ brands: [], categories: [] }} saving={false}
      canWrite canWritePrices canReadCost onSave={onSave} onClose={vi.fn()} />);
    const editor = within(screen.getByRole('dialog'));
    for (const [label, value] of [['货号', product.catalogNumber], ['产品名称', product.name], ['品牌', product.brand]]) {
      fireEvent.change(editor.getByLabelText(label, { exact: true }), { target: { value } });
    }
    const images = within(editor.getByRole('region', { name: '应用场景图片' }));
    const addImage = () => fireEvent.click(images.getByRole('button', { name: '添加图片' }));
    for (const reference of [wb1, flow]) {
      addImage();
      const row = within(images.getAllByRole('listitem').at(-1)!);
      fireEvent.change(row.getByLabelText('图片链接'), { target: { value: reference.url } });
      fireEvent.change(row.getByLabelText('应用'), { target: { value: reference.application } });
      expect(row.getByLabelText('图注')).toHaveAttribute('maxlength', '1000');
      fireEvent.change(row.getByLabelText('图注'), { target: { value: reference.caption } });
    }
    const flowRow = within(images.getAllByRole('listitem')[1]);
    fireEvent.change(flowRow.getByLabelText('图片类型'), { target: { value: 'gallery' } });
    fireEvent.click(flowRow.getByRole('button', { name: '上移' }));
    addImage();
    fireEvent.click(within(images.getAllByRole('listitem')[2]).getByRole('button', { name: '移除' }));
    fireEvent.click(editor.getByRole('tab', { name: '价格与活动' }));
    fireEvent.change(editor.getByLabelText('日常售价'), { target: { value: '42' } });
    fireEvent.click(editor.getByRole('button', { name: '保存商品' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      catalogNumber: product.catalogNumber,
      images: [
        { ...flow, applicationRaw: null, kind: 'gallery' },
        { ...wb1, applicationRaw: null, kind: 'validation' },
      ],
    }), true));
  });
});
