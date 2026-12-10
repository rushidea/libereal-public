import { configuredPromotionHubs } from './unified-promotion-hub-config';
import type { HubConfig } from './unified-promotion-hub-types';

/** Deployment-owned storefront configuration. API requests can only select a registered key. */
export const PROMOTION_HUBS: readonly HubConfig[] = configuredPromotionHubs;

export function findPromotionHub(key: string | null | undefined): HubConfig | undefined {
  return PROMOTION_HUBS.find((hub) => hub.key === key);
}
