-- CreateTable
CREATE TABLE "InvoiceProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "taxId" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "InvoiceProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceProfile_userId_title_taxId_key" ON "InvoiceProfile"("userId", "title", "taxId");

-- CreateIndex
CREATE INDEX "InvoiceProfile_userId_isDefault_updatedAt_idx" ON "InvoiceProfile"("userId", "isDefault", "updatedAt");
