export type SceneCampaignBanner = {
  id: string;
  brand: string;
  title: string;
  offer: string;
  href: string;
  actionLabel?: string;
  endsAt?: string | null;
};

/**
 * Public 仓库默认空契约：不硬编码任何真实商业促销活动。
 * 私有部署覆盖层可在同名模块中注入当前有效活动条目。
 */
export const SCENE_CAMPAIGN_BANNERS: Readonly<Record<string, readonly SceneCampaignBanner[]>> = {};

export function getSceneCampaignBanner(sceneSlug: string): SceneCampaignBanner | null {
  const list = SCENE_CAMPAIGN_BANNERS[sceneSlug];
  if (!list || list.length === 0) return null;
  const now = Date.now();
  const active = list.find((item) => !item.endsAt || Date.parse(item.endsAt) > now);
  return active ?? null;
}
