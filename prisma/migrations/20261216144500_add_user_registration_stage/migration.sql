ALTER TABLE "User" ADD COLUMN "registrationStage" TEXT NOT NULL DEFAULT 'formal';
ALTER TABLE "User" ADD COLUMN "profileCompletedAt" DATETIME;
