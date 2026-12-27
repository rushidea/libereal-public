/**
 * 产品详情页 URL。货号与品牌均编码，避免特殊字符导致路由失败。
 */
export function getProductDetailHref(catalogNumber: string, brand: string): string {
  return `/products/${encodeURIComponent(catalogNumber)}?brand=${encodeURIComponent(brand)}`;
}

/**
 * 兼容编码后的动态路由参数（如 prod%3A... 或含斜杠货号），解码失败时保留原值。
 */
export function decodeProductRouteParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
