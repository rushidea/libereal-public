import { describe, expect, it } from 'vitest';
import { getProductDisplayPrice } from '@/lib/product-pricing';
import {
  buildFaqPageJsonLd,
  buildOrganizationJsonLd,
  buildProductJsonLd,
  buildTechArticleJsonLd,
  buildWebSiteJsonLd,
  serializeJsonLd,
} from '@/lib/seo/json-ld';

describe('serializeJsonLd', () => {
  it('escapes sequences that could break a script element', () => {
    const encoded = serializeJsonLd({ note: '</script><script>alert(1)' });
    expect(encoded).not.toContain('</script>');
    expect(encoded).toContain('\\u003c/script>');
  });
});

describe('site identity JSON-LD', () => {
  it('links the LIBEREAL website to its legal operator', () => {
    const organization = buildOrganizationJsonLd();
    const website = buildWebSiteJsonLd();

    expect(organization).toMatchObject({
      '@type': 'Organization',
      name: '南京天放生物科技有限公司',
      legalName: '南京天放生物科技有限公司',
      alternateName: 'LIBEREAL',
    });
    expect(website).toMatchObject({
      '@type': 'WebSite',
      name: 'LIBEREAL | 南京天放生物科技有限公司',
      alternateName: 'LIBEREAL',
      description: expect.stringContaining('面向生物、医学科研场景，连接实验路径、产品采购与技术支持'),
      publisher: { '@id': organization['@id'] },
    });
  });
});

describe('buildProductJsonLd', () => {
  it('uses anonymous public price with seller metadata and returns null for inquiry products', () => {
    const guestDisplayPrice = getProductDisplayPrice(
      { price: 100, originalPrice: 200, brand: 'Abcam' },
      { isFormalMember: false },
    );
    const priced = buildProductJsonLd({
      name: 'AKT Antibody',
      brand: 'Abcam',
      catalogNumber: 'ab123',
      canonicalPath: '/products/ab123?brand=Abcam',
      guestDisplayPrice,
      inStock: true,
      pricingMode: 'fixed',
    }) as { offers?: { '@type': string; price: number; itemCondition: string; seller: { '@id': string } } };
    expect(priced?.offers).toMatchObject({
      '@type': 'Offer',
      price: 100,
      priceCurrency: 'CNY',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@id': expect.stringContaining('/#organization') },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'CN',
        returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
        merchantReturnLink: expect.stringContaining('/legal/sales-terms'),
      },
    });
    expect(priced?.offers).not.toHaveProperty('shippingDetails');

    const inquiry = buildProductJsonLd({
      name: 'Custom Antibody',
      brand: 'Abcam',
      catalogNumber: 'ab999',
      canonicalPath: '/products/ab999?brand=Abcam',
      guestDisplayPrice,
      inStock: true,
      pricingMode: 'inquiry',
    });
    expect(inquiry).toBeNull();
  });

  it('emits AggregateOffer when multiple distinct guest variant prices exist', () => {
    const guestDisplayPrice = getProductDisplayPrice(
      { price: 120, originalPrice: 200, brand: 'Abcam' },
      { isFormalMember: false },
    );
    const multi = buildProductJsonLd({
      name: 'GAPDH Antibody',
      brand: 'Abcam',
      catalogNumber: 'ab9485',
      canonicalPath: '/products/ab9485?brand=Abcam',
      guestDisplayPrice,
      variantPrices: [120, 260, 480],
      inStock: true,
      pricingMode: 'fixed',
    }) as { offers?: { '@type': string; lowPrice: number; highPrice: number; offerCount: number } };
    expect(multi?.offers).toMatchObject({
      '@type': 'AggregateOffer',
      lowPrice: 120,
      highPrice: 480,
      offerCount: 4,
      priceCurrency: 'CNY',
    });
  });
});

describe('buildTechArticleJsonLd', () => {
  it('links protocol articles to canonical URL and organization publisher', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://libereal.cn';
    const doc = buildTechArticleJsonLd({
      headline: 'Western Blot 实验指南',
      description: '完整流程说明。',
      canonicalPath: '/protocols/western-blot',
      articleSection: '蛋白检测',
    });
    expect(doc).toMatchObject({
      '@type': 'TechArticle',
      headline: 'Western Blot 实验指南',
      url: 'https://libereal.cn/protocols/western-blot',
      articleSection: '蛋白检测',
      publisher: { '@id': 'https://libereal.cn/#organization' },
    });
  });
});

describe('buildFaqPageJsonLd', () => {
  it('emits Question entries from shared FAQ data', () => {
    const jsonLd = buildFaqPageJsonLd([{ q: '如何下单？', a: '提交询价表单。' }]);
    expect(jsonLd['@type']).toBe('FAQPage');
    expect(jsonLd.mainEntity[0]).toMatchObject({
      '@type': 'Question',
      name: '如何下单？',
    });
  });
});
