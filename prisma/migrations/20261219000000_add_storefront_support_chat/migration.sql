-- CreateTable
CREATE TABLE "SupportConversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "visitorTokenHash" TEXT NOT NULL,
    "userId" TEXT,
    "visitorName" TEXT,
    "visitorEmail" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ai',
    "entryPath" TEXT,
    "viewingProduct" TEXT,
    "feishuChatId" TEXT,
    "feishuRootMessageId" TEXT,
    "feishuThreadId" TEXT,
    "handoffRequestedAt" DATETIME,
    "humanJoinedAt" DATETIME,
    "lastVisitorMessageAt" DATETIME,
    "lastReplyAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SupportMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversationId" TEXT NOT NULL,
    "senderType" TEXT NOT NULL,
    "senderLabel" TEXT,
    "content" TEXT NOT NULL,
    "suggestHandoff" BOOLEAN NOT NULL DEFAULT false,
    "externalMessageId" TEXT,
    "feishuSyncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupportMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "SupportConversation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "SupportConversation_visitorTokenHash_status_updatedAt_idx" ON "SupportConversation"("visitorTokenHash", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "SupportConversation_status_feishuRootMessageId_idx" ON "SupportConversation"("status", "feishuRootMessageId");

-- CreateIndex
CREATE INDEX "SupportConversation_feishuRootMessageId_idx" ON "SupportConversation"("feishuRootMessageId");

-- CreateIndex
CREATE INDEX "SupportConversation_feishuThreadId_idx" ON "SupportConversation"("feishuThreadId");

-- CreateIndex
CREATE INDEX "SupportConversation_userId_idx" ON "SupportConversation"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SupportMessage_externalMessageId_key" ON "SupportMessage"("externalMessageId");

-- CreateIndex
CREATE INDEX "SupportMessage_conversationId_createdAt_idx" ON "SupportMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "SupportMessage_conversationId_senderType_feishuSyncedAt_idx" ON "SupportMessage"("conversationId", "senderType", "feishuSyncedAt");
