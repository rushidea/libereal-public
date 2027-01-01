-- CreateTable
CREATE TABLE "UserInvitation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "inviterId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "inviteeName" TEXT NOT NULL,
    "inviteeEmail" TEXT,
    "inviteePhone" TEXT,
    "inviteeIdentity" TEXT,
    "institutionType" TEXT,
    "institutionName" TEXT,
    "institutionUnit" TEXT,
    "department" TEXT,
    "institutionFacility" TEXT,
    "piLab" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "rewardPoints" INTEGER NOT NULL DEFAULT 2000,
    "acceptedByUserId" TEXT,
    "acceptedAt" DATETIME,
    "rewardedAt" DATETIME,
    "revokedAt" DATETIME,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserInvitation_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "UserInvitation_acceptedByUserId_fkey" FOREIGN KEY ("acceptedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "UserInvitation_token_key" ON "UserInvitation"("token");

-- CreateIndex
CREATE UNIQUE INDEX "UserInvitation_acceptedByUserId_key" ON "UserInvitation"("acceptedByUserId");

-- CreateIndex
CREATE INDEX "UserInvitation_inviterId_createdAt_idx" ON "UserInvitation"("inviterId", "createdAt");

-- CreateIndex
CREATE INDEX "UserInvitation_status_expiresAt_idx" ON "UserInvitation"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "UserInvitation_inviteeEmail_idx" ON "UserInvitation"("inviteeEmail");
