-- CreateTable
CREATE TABLE "EmailDeliveryLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventType" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'system',
    "triggerMode" TEXT NOT NULL DEFAULT 'sync',
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "deliveryState" TEXT,
    "fromAddress" TEXT,
    "recipients" TEXT NOT NULL,
    "recipientSearch" TEXT NOT NULL,
    "replyTo" TEXT,
    "subject" TEXT NOT NULL,
    "bodyPreview" TEXT,
    "isSensitive" BOOLEAN NOT NULL DEFAULT false,
    "targetType" TEXT,
    "targetId" TEXT,
    "taskId" TEXT,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "idempotencyKey" TEXT,
    "providerMessageId" TEXT,
    "httpStatus" INTEGER,
    "latencyMs" INTEGER,
    "errorMessage" TEXT,
    "metadata" TEXT,
    "webhookStatus" TEXT,
    "webhookUpdatedAt" DATETIME,
    "webhookEventId" TEXT,
    "webhookDetail" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_createdAt_idx" ON "EmailDeliveryLog"("createdAt");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_eventType_createdAt_idx" ON "EmailDeliveryLog"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_status_createdAt_idx" ON "EmailDeliveryLog"("status", "createdAt");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_webhookStatus_createdAt_idx" ON "EmailDeliveryLog"("webhookStatus", "createdAt");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_targetType_targetId_idx" ON "EmailDeliveryLog"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_taskId_idx" ON "EmailDeliveryLog"("taskId");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_providerMessageId_idx" ON "EmailDeliveryLog"("providerMessageId");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_recipientSearch_idx" ON "EmailDeliveryLog"("recipientSearch");
