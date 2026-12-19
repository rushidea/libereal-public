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
  emailVerified?: string | null;
  phoneVerifiedAt?: string | null;
  legalAcceptedAt?: string | null;
  group?: { id: string; name: string; status?: string } | null;
  groupRole?: string | null;
};
type OrgCreationGrantField = {
  organizationCreationGrant?: {
    grantedAt: string;
    grantedBy: { id: string; name: string | null; email: string } | null;
  } | null;
};
export type UserListRow = PointsBalances & RegistrationStageFields & Omit<UsersList['users'][number], keyof RegistrationStageFields>;
export type UserDetail = PointsBalances & RegistrationStageFields & OrgCreationGrantField & Omit<JsonDates<NonNullable<Awaited<ReturnType<typeof adminUserDetail>>>>, keyof RegistrationStageFields | keyof OrgCreationGrantField>;

export type UserOption = { id: string; name: string; status?: string };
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
