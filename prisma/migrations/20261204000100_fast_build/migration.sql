-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "carrier" TEXT,
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "stockReserved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "trackingNumber" TEXT;

-- AlterTable
ALTER TABLE "Provider" ADD COLUMN     "closedOnPoya" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "closedOnPublicHolidays" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "DeliveryRate" (
    "id" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "feeMinor" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "DeliveryRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Holiday" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderClosure" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "reason" VARCHAR(160) NOT NULL,
    "customHours" VARCHAR(80),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProviderClosure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryRate_district_key" ON "DeliveryRate"("district");

-- CreateIndex
CREATE UNIQUE INDEX "Holiday_date_kind_key" ON "Holiday"("date", "kind");

-- CreateIndex
CREATE INDEX "ProviderClosure_providerId_startDate_idx" ON "ProviderClosure"("providerId", "startDate");

-- AddForeignKey
ALTER TABLE "ProviderClosure" ADD CONSTRAINT "ProviderClosure_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed the 25 districts of Sri Lanka (fee NULL = use SHIPPING_FEE_MINOR), all active.
INSERT INTO "DeliveryRate" ("id", "district", "feeMinor", "active") VALUES
  ('dr_ampara','Ampara',NULL,true),('dr_anuradhapura','Anuradhapura',NULL,true),('dr_badulla','Badulla',NULL,true),
  ('dr_batticaloa','Batticaloa',NULL,true),('dr_colombo','Colombo',NULL,true),('dr_galle','Galle',NULL,true),
  ('dr_gampaha','Gampaha',NULL,true),('dr_hambantota','Hambantota',NULL,true),('dr_jaffna','Jaffna',NULL,true),
  ('dr_kalutara','Kalutara',NULL,true),('dr_kandy','Kandy',NULL,true),('dr_kegalle','Kegalle',NULL,true),
  ('dr_kilinochchi','Kilinochchi',NULL,true),('dr_kurunegala','Kurunegala',NULL,true),('dr_mannar','Mannar',NULL,true),
  ('dr_matale','Matale',NULL,true),('dr_matara','Matara',NULL,true),('dr_monaragala','Monaragala',NULL,true),
  ('dr_mullaitivu','Mullaitivu',NULL,true),('dr_nuwara_eliya','Nuwara Eliya',NULL,true),('dr_polonnaruwa','Polonnaruwa',NULL,true),
  ('dr_puttalam','Puttalam',NULL,true),('dr_ratnapura','Ratnapura',NULL,true),('dr_trincomalee','Trincomalee',NULL,true),
  ('dr_vavuniya','Vavuniya',NULL,true);
