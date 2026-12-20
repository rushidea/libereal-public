import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  canonicalProductImageAssetKey,
  getProductReferenceImages,
  isGenericFallbackProductImage,
  mergeProductReferenceImages,
} from '@/lib/product-reference-images';

const tempRoots: string[] = [];

function createTempPublicRoot() {
  const dir = mkdtempSync(path.join(tmpdir(), 'libereal-ref-images-'));
  tempRoots.push(dir);
  return dir;
}

describe('product-reference-images', () => {
  afterEach(() => {
    while (tempRoots.length > 0) {
      const dir = tempRoots.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('识别通用品类兜底图并排除出参考图集合', () => {
    expect(isGenericFallbackProductImage('/images/products/sample/general.webp')).toBe(true);
    expect(isGenericFallbackProductImage('/images/products/sample/general.png?v=1')).toBe(true);
    expect(isGenericFallbackProductImage('/images/products/sample/ck04.webp')).toBe(false);
    expect(getProductReferenceImages('/images/products/sample/general.webp')).toEqual([]);
  });

  it('在安全根目录内发现主图及编号兄弟图，并拒绝目录穿越或非法主机', () => {
    const publicRoot = createTempPublicRoot();
    const galleryDir = path.join(publicRoot, 'images', 'products', 'sample');
    mkdirSync(galleryDir, { recursive: true });
    writeFileSync(path.join(galleryDir, 'demo-1.webp'), '1');
    writeFileSync(path.join(galleryDir, 'demo-2.webp'), '2');
    writeFileSync(path.join(galleryDir, 'demo-3.webp'), '3');
    writeFileSync(path.join(galleryDir, 'demo-6.webp'), '6');

    expect(getProductReferenceImages('/images/products/sample/demo-1.webp', publicRoot)).toEqual([
      '/images/products/sample/demo-1.webp',
      '/images/products/sample/demo-2.webp',
      '/images/products/sample/demo-3.webp',
    ]);

    writeFileSync(path.join(galleryDir, 'sg07.webp'), 'main');
    writeFileSync(path.join(galleryDir, 'sg07-2.webp'), 'extra');
    expect(getProductReferenceImages('/images/products/sample/sg07.webp', publicRoot)).toEqual([
      '/images/products/sample/sg07.webp',
      '/images/products/sample/sg07-2.webp',
    ]);

    expect(getProductReferenceImages('/images/products/sample/missing.webp', publicRoot)).toEqual([]);
    expect(getProductReferenceImages('/images/products/../../etc/passwd.webp', publicRoot)).toEqual([]);
    expect(getProductReferenceImages('https://images.example.invalid/item/ref.png', publicRoot)).toEqual([
      'https://images.example.invalid/item/ref.png',
    ]);
    expect(getProductReferenceImages('https://www.abcepta.com.cn/item/ref.png', publicRoot)).toEqual([]);
  });

  it('归一化 AEM renditions 与查询参数，合并同一底图的不同衍生链接并保留元数据', () => {
    const baseUrl = 'https://images.example.invalid/content/dam/sample/item/foo-img167691.jpg';
    const renditionUrl = `${baseUrl}/_jcr_content/renditions/webp-768.webp`;
    const otherAssetUrl = 'https://images.example.invalid/content/dam/sample/item/foo-img167692.jpg';

    expect(canonicalProductImageAssetKey(baseUrl)).toBe(baseUrl);
    expect(canonicalProductImageAssetKey(renditionUrl)).toBe(baseUrl);
    expect(canonicalProductImageAssetKey(`${renditionUrl}?v=2#panel`)).toBe(baseUrl);

    expect(
      mergeProductReferenceImages(baseUrl, [
        {
          url: renditionUrl,
          application: 'WB',
          applicationRaw: 'Western Blot',
          caption: 'WB validation panel.',
          kind: 'validation',
        },
        {
          url: baseUrl,
        },
        {
          url: otherAssetUrl,
          application: 'IHC-P',
          caption: 'IHC-P validation panel.',
        },
      ]),
    ).toEqual([
      {
        url: baseUrl,
        application: 'WB',
        applicationRaw: 'Western Blot',
        caption: 'WB validation panel.',
        kind: 'validation',
      },
      {
        url: otherAssetUrl,
        application: 'IHC-P',
        applicationRaw: undefined,
        caption: 'IHC-P validation panel.',
        kind: undefined,
      },
    ]);

    expect(
      mergeProductReferenceImages(baseUrl, [
        {
          url: renditionUrl,
          application: 'ICC/IF',
          caption: 'IF panel.',
        },
      ]),
    ).toEqual([
      {
        url: baseUrl,
        application: 'ICC/IF',
        applicationRaw: undefined,
        caption: 'IF panel.',
        kind: undefined,
      },
    ]);

    expect(
      mergeProductReferenceImages(undefined, [
        {
          url: baseUrl,
        },
        {
          url: `${renditionUrl}?w=768`,
          application: 'Flow Cytometry',
          caption: 'Flow panel.',
        },
      ]),
    ).toEqual([
      {
        url: baseUrl,
        application: 'Flow Cytometry',
        applicationRaw: undefined,
        caption: 'Flow panel.',
        kind: undefined,
      },
    ]);
  });
});
