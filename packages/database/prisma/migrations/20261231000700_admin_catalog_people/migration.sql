-- Additive only. Products & Services gain a type, code, category and internal notes; employees gain a designation.
-- Existing rows keep working: every new column is optional, and existing catalog items default to "Service".
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'SERVICE';
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "code" TEXT;
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "notes" TEXT;
-- Codes are unique per organization when set (several items may have no code).
CREATE UNIQUE INDEX IF NOT EXISTS "services_organization_id_code_key" ON "services"("organization_id", "code");
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "designation" TEXT;
