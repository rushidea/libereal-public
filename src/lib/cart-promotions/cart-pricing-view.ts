export type PromotionPreference = { excludedPromotionIds?: string[] };

export type CartLinePromotion = {
  id: string;
  name: string;
  role: 'benefit' | 'qualifier';
  savedCents: number;
  sharedQuotaGroup?: string;
};

export type AppliedCartPromotionGroup = Omit<CartLinePromotion, 'role'> & { lineIndices: number[] };

export type CartPromotionPlan = {
  id: string;
  label: string;
  promotionIds: string[];
  promotionNames: string[];
  totalCents: number;
  savedCents: number;
  excludedPromotionIds: string[];
};

export type CartPricingView = {
  linePromotions: CartLinePromotion[][];
  appliedGroups: AppliedCartPromotionGroup[];
  alternativePlans: CartPromotionPlan[];
};
