-- CreateTable
CREATE TABLE "PriceTraceAnchor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "anchorDate" TEXT NOT NULL,
    "fromSeq" INTEGER NOT NULL,
    "toSeq" INTEGER NOT NULL,
    "entryCount" INTEGER NOT NULL,
    "merkleRoot" TEXT NOT NULL,
    "prevAnchorHash" TEXT NOT NULL,
    "anchorHash" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "externalProofType" TEXT NOT NULL DEFAULT 'local',
    "externalProofPayload" TEXT,
    "status" TEXT NOT NULL DEFAULT 'sealed',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "PriceTraceEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "seq" INTEGER NOT NULL,
    "masterCode" TEXT NOT NULL,
    "userId" TEXT,
    "userEmailSnapshot" TEXT,
    "userNameSnapshot" TEXT,
    "sessionId" TEXT,
    "organizationId" TEXT,
    "isFormalMember" BOOLEAN NOT NULL DEFAULT false,
    "routePath" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT,
    "priceFingerprint" TEXT,
    "ip" TEXT,
    "userAgentHash" TEXT,
    "prevHash" TEXT NOT NULL,
    "recordHash" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "anchorId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PriceTraceEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PriceTraceEntry_anchorId_fkey" FOREIGN KEY ("anchorId") REFERENCES "PriceTraceAnchor" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "PriceTraceAnchor_anchorDate_key" ON "PriceTraceAnchor"("anchorDate");

-- CreateIndex
CREATE UNIQUE INDEX "PriceTraceAnchor_anchorHash_key" ON "PriceTraceAnchor"("anchorHash");

-- CreateIndex
CREATE INDEX "PriceTraceAnchor_createdAt_idx" ON "PriceTraceAnchor"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PriceTraceEntry_seq_key" ON "PriceTraceEntry"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "PriceTraceEntry_masterCode_key" ON "PriceTraceEntry"("masterCode");

-- CreateIndex
CREATE UNIQUE INDEX "PriceTraceEntry_recordHash_key" ON "PriceTraceEntry"("recordHash");

-- CreateIndex
CREATE INDEX "PriceTraceEntry_userId_createdAt_idx" ON "PriceTraceEntry"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PriceTraceEntry_userId_resourceType_resourceId_expiresAt_idx" ON "PriceTraceEntry"("userId", "resourceType", "resourceId", "expiresAt");

-- CreateIndex
CREATE INDEX "PriceTraceEntry_resourceType_resourceId_idx" ON "PriceTraceEntry"("resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "PriceTraceEntry_anchorId_idx" ON "PriceTraceEntry"("anchorId");

-- CreateIndex
CREATE INDEX "PriceTraceEntry_createdAt_idx" ON "PriceTraceEntry"("createdAt");
