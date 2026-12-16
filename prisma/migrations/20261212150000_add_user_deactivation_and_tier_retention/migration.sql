-- AlterTable
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "deactivatedAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "deactivatedReason" TEXT;
ALTER TABLE "User" ADD COLUMN "tierBelowSince" DATETIME;
ALTER TABLE "User" ADD COLUMN "tierEvaluatedAt" DATETIME;

-- Historical accounts with the legacy first-order review flag must remain
-- visible in the admin pending queue. Do not rewrite rejected accounts or
-- administrator accounts, even if their legacy flag is still set.
UPDATE "User"
SET "approvalStatus" = 'pending'
WHERE "role" <> 'admin'
  AND "approvalStatus" = 'approved'
  AND "isNewUser" = 1;

-- AlterTable
ALTER TABLE "WechatMiniLoginChallenge" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "UserTierHistory" ADD COLUMN "actorId" TEXT;

-- CreateIndex
CREATE INDEX "User_role_tierEvaluatedAt_idx" ON "User"("role", "tierEvaluatedAt");

-- CreateIndex
CREATE INDEX "User_createdAt_id_idx" ON "User"("createdAt", "id");

-- CreateIndex
CREATE INDEX "User_approvalStatus_createdAt_idx" ON "User"("approvalStatus", "createdAt");

-- CreateIndex
CREATE INDEX "User_tier_createdAt_idx" ON "User"("tier", "createdAt");

-- CreateIndex
CREATE INDEX "User_deactivatedAt_idx" ON "User"("deactivatedAt");

-- CreateIndex
CREATE INDEX "User_sourceTemplateId_idx" ON "User"("sourceTemplateId");

-- CreateIndex
CREATE INDEX "User_tierBelowSince_idx" ON "User"("tierBelowSince");

-- CreateIndex
CREATE INDEX "Order_customerId_status_paidAt_idx" ON "Order"("customerId", "status", "paidAt");
