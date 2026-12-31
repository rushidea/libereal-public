-- AlterTable
ALTER TABLE "User" ADD COLUMN "kycStatus" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "User" ADD COLUMN "kycVerifiedAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "kycDocType" TEXT;
ALTER TABLE "User" ADD COLUMN "kycReviewedBy" TEXT;
ALTER TABLE "User" ADD COLUMN "kycRejectReason" TEXT;

-- CreateTable
CREATE TABLE "KycSubmission" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "captureSource" TEXT NOT NULL DEFAULT 'live_camera',
    "consentAcceptedAt" DATETIME NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "imageRelativePath" TEXT,
    "imageMimeType" TEXT,
    "imageSha256" TEXT,
    "imageDeletedAt" DATETIME,
    "imageDeleteAfterAt" DATETIME,
    "reviewedAt" DATETIME,
    "reviewedBy" TEXT,
    "reviewNote" TEXT,
    "triggerContext" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KycSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KycCaptureSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "docType" TEXT,
    "triggerContext" TEXT,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "submissionId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KycCaptureSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "KycSubmission_userId_createdAt_idx" ON "KycSubmission"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "KycSubmission_status_createdAt_idx" ON "KycSubmission"("status", "createdAt");

-- CreateIndex
CREATE INDEX "KycSubmission_imageDeleteAfterAt_idx" ON "KycSubmission"("imageDeleteAfterAt");

-- CreateIndex
CREATE UNIQUE INDEX "KycCaptureSession_tokenHash_key" ON "KycCaptureSession"("tokenHash");

-- CreateIndex
CREATE INDEX "KycCaptureSession_userId_createdAt_idx" ON "KycCaptureSession"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "KycCaptureSession_expiresAt_idx" ON "KycCaptureSession"("expiresAt");
