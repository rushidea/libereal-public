-- AlterTable
ALTER TABLE "SupplierBrandAgreement" ADD COLUMN "procurementMode" TEXT NOT NULL DEFAULT 'quote_outreach';
ALTER TABLE "SupplierBrandAgreement" ADD COLUMN "portalOrderUrl" TEXT;
