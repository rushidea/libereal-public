UPDATE "LegalDocument" SET "version" = '2026-12-17' WHERE "id" IN (
  'site-privacy',
  'site-terms',
  'site-sales-terms'
);

UPDATE "LegalDocument"
SET "showOnOpenPlatform" = true
WHERE "id" = 'supplier-agreement';

UPDATE "LegalDocument"
SET "published" = false,
    "showOnLegalPage" = false,
    "showOnOpenPlatform" = false,
    "description" = '待法务修订（当前自营采购模式暂不对外展示）。'
WHERE "id" = 'open-platform';
