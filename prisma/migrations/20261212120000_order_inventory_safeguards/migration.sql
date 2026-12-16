ALTER TABLE "Shipment" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "Shipment" ADD COLUMN "idempotencyFingerprint" TEXT;
CREATE UNIQUE INDEX "Shipment_orderId_idempotencyKey_key" ON "Shipment"("orderId", "idempotencyKey");

ALTER TABLE "OrderItem" ADD COLUMN "inventoryExempt" BOOLEAN NOT NULL DEFAULT false;
-- Preserve legacy references for audit. A reservation still takes precedence over catalog visibility.
-- Match the whole active catalog before granting any exemption. A parent and
-- its one exact package count as one product; several packages are ambiguous.
WITH catalog AS MATERIALIZED (
  SELECT lower(trim(p.catalogNumber)) AS sku, lower(trim(p.brand)) AS brand,
         p.id AS productId, NULL AS variantId, lower(trim(p.spec)) AS spec
  FROM Product p WHERE p.deletedAt IS NULL
  UNION ALL
  SELECT lower(trim(v.catalogNumber)), lower(trim(p.brand)), p.id, v.id, lower(trim(v.spec))
  FROM ProductVariant v JOIN Product p ON p.id = v.productId
  WHERE v.isActive = 1 AND p.deletedAt IS NULL
), candidates AS (
  SELECT i.id, c.productId, c.variantId, c.spec,
         CASE WHEN json_valid(i.metadata) THEN
           nullif(lower(trim(json_extract(i.metadata, '$.spec'))), '') END AS lineSpec
  FROM OrderItem i JOIN "Order" o ON o.id = i.orderId
  LEFT JOIN catalog c ON c.sku = lower(trim(i.catalogNumber)) AND c.sku <> ''
    AND (coalesce(trim(i.brand), '') = '' OR c.brand = lower(trim(i.brand)))
  WHERE i.shippedQty < i.quantity AND o.status NOT IN ('completed', 'shipped', 'closed', 'cancelled')
    AND NOT EXISTS (SELECT 1 FROM Product p WHERE p.id = i.productId AND p.deletedAt IS NULL)
    AND NOT EXISTS (SELECT 1 FROM InventoryReservation r WHERE r.orderItemId = i.id)
), matches AS (
  SELECT id, count(DISTINCT productId) AS products, min(productId) AS productId,
         count(variantId) AS packages,
         max(CASE WHEN variantId IS NULL THEN nullif(spec, '') END) AS parentSpec,
         max(lineSpec) AS lineSpec,
         count(variantId) FILTER (WHERE lineSpec IS NULL OR spec = lineSpec) AS variants,
         min(variantId) FILTER (WHERE lineSpec IS NULL OR spec = lineSpec) AS variantId
  FROM candidates GROUP BY id
)
UPDATE OrderItem AS i
SET inventoryExempt = (m.products = 0),
    productId = coalesce(m.productId, i.productId),
    metadata = CASE
      WHEN m.variantId IS NOT NULL THEN json_set(
        CASE WHEN json_valid(i.metadata) THEN
          CASE WHEN json_type(i.metadata) = 'object' THEN i.metadata ELSE '{}' END
        ELSE '{}' END, '$.variantId', m.variantId)
      WHEN m.products = 1 AND json_valid(i.metadata) THEN json_remove(i.metadata, '$.variantId')
      ELSE i.metadata END
FROM matches m
WHERE i.id = m.id AND m.products <= 1 AND (
  m.packages = 0
  -- A shared number needs a specification when the parent has one.
  OR (m.variants = 1 AND (m.lineSpec IS NOT NULL OR m.parentSpec IS NULL))
  OR (m.variants = 0 AND m.lineSpec = m.parentSpec)
);
