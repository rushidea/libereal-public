import type { adminUserDetail, listAdminUsers } from '@/lib/admin-user-query';

type JsonDates<T> = T extends Date ? string : T extends object ? { [K in keyof T]: JsonDates<T[K]> } : T;

// Keep nullable credit, overdue and spending fields aligned with the API.
export type UsersList = JsonDates<Awaited<ReturnType<typeof listAdminUsers>>>;
type PointsBalances = {
  rebatePoints?: number;
  pendingRebatePoints?: number;
  cashWalletCents?: number;
};
type RegistrationStageFields = {
  registrationStage?: string;
  profileCompletedAt?: string | null;
};
export type UserListRow = PointsBalances & RegistrationStageFields & Omit<UsersList['users'][number], keyof RegistrationStageFields>;
export type UserDetail = PointsBalances & RegistrationStageFields & Omit<JsonDates<NonNullable<Awaited<ReturnType<typeof adminUserDetail>>>>, keyof RegistrationStageFields>;

export type UserOption = { id: string; name: string };
/** Public tier metadata is intentionally sparse unless the matching read scope is present. */
export type UserTierOption = {
  level: number;
  name: string;
  min?: number;
  discountRate?: number;
  creditLimit?: number;
};
export type UsersMeta = {
  tiers: UserTierOption[];
  templates: UserOption[];
  organizations: UserOption[];
  groups: UserOption[];
};

export type TierRecalculation = {
  spend24m: number | null;
  qualifiedTier: string;
  previousTier: string;
  newTier: string;
  action: string;
  tierEvaluatedAt: string;
  tierBelowSince: string | null;
  retentionMonthsElapsed: number;
  retentionMonthsRemaining: number;
};
