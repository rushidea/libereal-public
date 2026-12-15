export type PointsTab = 'adjust' | 'inject' | 'groups' | 'logs' | 'redemptions' | 'products';

export interface PointsLog {
  id: string;
  userId: string;
  delta: number;
  walletType?: 'rebate_points' | 'cash_wallet' | 'legacy' | null;
  expiresAt?: string | null;
  type: string;
  reason: string | null;
  relatedId: string | null;
  undoOfId: string | null;
  isUndone: boolean;
  adminEmail: string | null;
  createdAt: string;
  userName: string | null;
  userEmail: string;
  groupName?: string;
}

export interface Redemption {
  id: string;
  userId: string;
  productId: string;
  productName: string;
  pointsCost: number;
  status: string;
  pointsReturned: boolean;
  shippingInfo: string | null;
  trackingNumber: string | null;
  adminNote: string | null;
  variantName: string | null;
  createdAt: string;
  updatedAt: string;
  userName: string | null;
  userEmail: string;
}

export interface PointsProduct {
  id: string;
  name: string;
  description: string | null;
  category: string;
  imageUrl: string | null;
  pointsCost: number;
  stock: number;
  isActive: boolean | number;
  metadata: string | null;
  createdAt: string;
}

export interface ResearchGroupMember {
  id: string;
  role: string;
  user: { id: string; email: string; name: string | null };
}

export interface ResearchGroup {
  id: string;
  name: string;
  points: number;
  rebatePoints?: number;
  pendingRebatePoints?: number;
  cashWalletCents?: number;
  status: string;
  locked: boolean;
  memberCount: number;
  members: ResearchGroupMember[];
  createdAt: string;
  reviewedByEmail?: string | null;
}

export interface GroupLog {
  id: string;
  delta: number;
  walletType?: 'rebate_points' | 'cash_wallet' | 'legacy' | null;
  expiresAt?: string | null;
  type: string;
  reason: string | null;
  relatedId: string | null;
  actorName: string | null;
  adminEmail?: string | null;
  createdAt: string;
}

export interface UserSearchHit {
  id: string;
  name: string | null;
  email: string;
  points: number;
  rebatePoints?: number;
  pendingRebatePoints?: number;
  cashWalletCents?: number;
  tier?: string | null;
}

export type UserTarget = { userId: string; email?: never } | { email: string; userId?: never };

export function userTarget(selected: UserSearchHit | null, manual: string): UserTarget | null {
  if (selected) return { userId: selected.id };
  const value = manual.trim();
  if (!value) return null;
  return value.includes('@') ? { email: value } : { userId: value };
}

export function safeParseShippingInfo(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    const info: unknown = JSON.parse(raw);
    if (!info || typeof info !== 'object' || Array.isArray(info)) return null;
    const { name, phone, address } = info as Record<string, unknown>;
    return {
      name: typeof name === 'string' ? name : '',
      phone: typeof phone === 'string' ? phone : '',
      address: typeof address === 'string' ? address : '',
    };
  } catch {
    return null;
  }
}
