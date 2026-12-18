-- CreateTable
CREATE TABLE "ShipmentTracking" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "shipmentId" TEXT,
    "fulfillmentParcelId" TEXT,
    "direction" TEXT NOT NULL DEFAULT 'outbound',
    "carrierCode" TEXT NOT NULL DEFAULT 'SF',
    "waybillNo" TEXT NOT NULL,
    "checkPhoneLast4" TEXT,
    "packageLabel" TEXT,
    "firstStatusCode" TEXT,
    "secondaryStatusCode" TEXT,
    "latestOpCode" TEXT,
    "latestRemark" TEXT,
    "latestAcceptAddress" TEXT,
    "latestAcceptTime" DATETIME,
    "displayStage" TEXT NOT NULL DEFAULT 'pending_pickup',
    "isFinalStatus" BOOLEAN NOT NULL DEFAULT false,
    "isException" BOOLEAN NOT NULL DEFAULT false,
    "exceptionReasonCode" TEXT,
    "emptyReason" TEXT,
    "lastSyncAt" DATETIME,
    "nextSyncAt" DATETIME,
    "syncFailCount" INTEGER NOT NULL DEFAULT 0,
    "syncFailReason" TEXT,
    "shippedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ShipmentTracking_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ShipmentTracking_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ShipmentTracking_fulfillmentParcelId_fkey" FOREIGN KEY ("fulfillmentParcelId") REFERENCES "FulfillmentParcel" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ShipmentTrackingNode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "trackingId" TEXT NOT NULL,
    "waybillNo" TEXT NOT NULL,
    "acceptTime" DATETIME NOT NULL,
    "acceptAddress" TEXT,
    "opCode" TEXT,
    "remark" TEXT NOT NULL,
    "firstStatusCode" TEXT,
    "secondaryStatusCode" TEXT,
    "reasonCode" TEXT,
    "nodeHash" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'pull',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShipmentTrackingNode_trackingId_fkey" FOREIGN KEY ("trackingId") REFERENCES "ShipmentTracking" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SfApiLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "requestId" TEXT NOT NULL,
    "serviceCode" TEXT NOT NULL,
    "batchSize" INTEGER NOT NULL,
    "apiResultCode" TEXT,
    "errorCode" TEXT,
    "latencyMs" INTEGER NOT NULL,
    "isSuccess" BOOLEAN NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentTracking_shipmentId_key" ON "ShipmentTracking"("shipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentTracking_fulfillmentParcelId_key" ON "ShipmentTracking"("fulfillmentParcelId");

-- CreateIndex
CREATE INDEX "ShipmentTracking_orderId_createdAt_idx" ON "ShipmentTracking"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "ShipmentTracking_waybillNo_idx" ON "ShipmentTracking"("waybillNo");

-- CreateIndex
CREATE INDEX "ShipmentTracking_carrierCode_isFinalStatus_nextSyncAt_idx" ON "ShipmentTracking"("carrierCode", "isFinalStatus", "nextSyncAt");

-- CreateIndex
CREATE INDEX "ShipmentTracking_isException_updatedAt_idx" ON "ShipmentTracking"("isException", "updatedAt");

-- CreateIndex
CREATE INDEX "ShipmentTracking_direction_isFinalStatus_nextSyncAt_idx" ON "ShipmentTracking"("direction", "isFinalStatus", "nextSyncAt");

-- CreateIndex
CREATE INDEX "ShipmentTrackingNode_trackingId_acceptTime_idx" ON "ShipmentTrackingNode"("trackingId", "acceptTime");

-- CreateIndex
CREATE UNIQUE INDEX "ShipmentTrackingNode_trackingId_nodeHash_key" ON "ShipmentTrackingNode"("trackingId", "nodeHash");

-- CreateIndex
CREATE INDEX "SfApiLog_createdAt_idx" ON "SfApiLog"("createdAt");

-- CreateIndex
CREATE INDEX "SfApiLog_isSuccess_createdAt_idx" ON "SfApiLog"("isSuccess", "createdAt");
