-- AlterTable: add area_code and phone_number to company_contacts (nullable for backward compatibility)
ALTER TABLE "company_contacts"
ADD COLUMN IF NOT EXISTS "area_code" VARCHAR(10),
ADD COLUMN IF NOT EXISTS "phone_number" VARCHAR(20);

-- CreateIndex: fast lookup of primary contact per company
CREATE INDEX IF NOT EXISTS "company_contacts_company_id_is_primary_idx"
ON "company_contacts"("company_id", "is_primary");

