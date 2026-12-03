-- CreateEnum
CREATE TYPE "PetProfileKind" AS ENUM ('OWNED', 'REHOME');

-- DropIndex
DROP INDEX "Pet_ownerId_isArchived_idx";

-- AlterTable
ALTER TABLE "AdoptionListing" ADD COLUMN     "contactPhone" VARCHAR(16),
ADD COLUMN     "neutered" BOOLEAN,
ADD COLUMN     "rejectionReason" VARCHAR(500),
ADD COLUMN     "vaccinated" BOOLEAN;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "attentionNote" VARCHAR(300);

-- AlterTable
ALTER TABLE "Pet" ADD COLUMN     "profileKind" "PetProfileKind" NOT NULL DEFAULT 'OWNED';

-- CreateIndex
CREATE INDEX "Pet_ownerId_isArchived_profileKind_idx" ON "Pet"("ownerId", "isArchived", "profileKind");

-- DataFix 1: sample shelter pets (listing ids created by prisma/seed.ts start with 'listing-') are rehome animals.
UPDATE "Pet" SET "profileKind" = 'REHOME' WHERE id IN (SELECT "petId" FROM "AdoptionListing" WHERE id LIKE 'listing-%');

-- DataFix 2: listings built from a private owner profile are taken offline (kept in the DB, status only).
UPDATE "AdoptionListing" l SET status = 'REMOVED', "rejectionReason" = 'This listing was created before Dodoo separated private pet profiles from adoption listings. Please submit it again with the Rehome a pet form.'
FROM "Pet" p WHERE p.id = l."petId" AND p."profileKind" = 'OWNED' AND l.status IN ('DRAFT','PENDING_REVIEW','PUBLISHED','PAUSED');
