-- AlterTable
ALTER TABLE "SfApiLog" ADD COLUMN "carrierCode" TEXT NOT NULL DEFAULT 'SF';

-- CreateIndex
CREATE INDEX "SfApiLog_carrierCode_createdAt_idx" ON "SfApiLog"("carrierCode", "createdAt");
