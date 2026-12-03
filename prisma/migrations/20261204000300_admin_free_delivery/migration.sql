-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "paidAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Order_status_paidAt_idx" ON "Order"("status", "paidAt");

-- Backfill: when each paid order was paid = the first "order.paid" audit row, else its last update.
UPDATE "Order" o
SET "paidAt" = COALESCE((SELECT MIN(a."createdAt") FROM "AuditLog" a WHERE a.action = 'order.paid' AND a."resourceId" = o.id), o."updatedAt")
WHERE o.status IN ('PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'REFUNDED') AND o."paidAt" IS NULL;

-- Free delivery all over Sri Lanka: all 25 districts exist and charge nothing (staff may still switch a district off).
INSERT INTO "DeliveryRate" ("id", "district", "feeMinor", "active")
SELECT 'dr_' || lower(replace(d, ' ', '_')), d, 0, true
FROM unnest(ARRAY['Ampara','Anuradhapura','Badulla','Batticaloa','Colombo','Galle','Gampaha','Hambantota','Jaffna','Kalutara','Kandy','Kegalle','Kilinochchi','Kurunegala','Mannar','Matale','Matara','Monaragala','Mullaitivu','Nuwara Eliya','Polonnaruwa','Puttalam','Ratnapura','Trincomalee','Vavuniya']) AS d
ON CONFLICT ("district") DO NOTHING;
UPDATE "DeliveryRate" SET "feeMinor" = 0;
