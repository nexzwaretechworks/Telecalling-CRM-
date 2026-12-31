-- Course enquiry CRM: students separate from enquiries, the notepad, simple admissions, password reset links,
-- document categories and versions, course batches. Existing rows are kept and linked; nothing is deleted.

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LeadStatus" ADD VALUE 'FOLLOW_UP';
ALTER TYPE "LeadStatus" ADD VALUE 'DEMO_SCHEDULED';
ALTER TYPE "LeadStatus" ADD VALUE 'FEES_DISCUSSION';
ALTER TYPE "LeadStatus" ADD VALUE 'NO_ANSWER';

-- AlterEnum
ALTER TYPE "ReminderKind" ADD VALUE 'REPEAT';




-- AlterTable
ALTER TABLE "attachments" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "note_id" UUID,
ADD COLUMN     "previous_id" UUID,
ADD COLUMN     "replaced_at" TIMESTAMP(3),
ADD COLUMN     "scan_status" TEXT NOT NULL DEFAULT 'SKIPPED',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "lead_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "interest_level" TEXT NOT NULL DEFAULT 'WARM',
ADD COLUMN     "learning_mode" TEXT,
ADD COLUMN     "preferred_batch" TEXT,
ADD COLUMN     "quoted_fee" DECIMAL(14,2),
ADD COLUMN     "student_id" UUID;

-- AlterTable
ALTER TABLE "services" ADD COLUMN     "batches" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "brochure_key" TEXT,
ADD COLUMN     "brochure_name" TEXT,
ADD COLUMN     "discounted_fee" DECIMAL(14,2),
ADD COLUMN     "upcoming_batch_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "push_details" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sound_alerts" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "whatsapp" TEXT,
    "email" TEXT,
    "location" TEXT,
    "qualification" TEXT,
    "college" TEXT,
    "experience" TEXT,
    "contact_preference" TEXT,
    "do_not_contact" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notes" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "lead_id" UUID,
    "student_id" UUID,
    "title" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "is_private" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "archived_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "note_revisions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "note_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "edited_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "note_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admissions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "lead_id" UUID NOT NULL,
    "student_id" UUID,
    "service_id" UUID,
    "admission_date" TIMESTAMP(3) NOT NULL,
    "batch" TEXT,
    "course_fee" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "agreed_fee" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "amount_paid" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "payment_status" TEXT NOT NULL DEFAULT 'PENDING',
    "counsellor_id" UUID,
    "remarks" TEXT,
    "created_by_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_resets" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "students_organization_id_phone_idx" ON "students"("organization_id", "phone");

-- CreateIndex
CREATE INDEX "students_created_by_id_idx" ON "students"("created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "students_organization_id_code_key" ON "students"("organization_id", "code");

-- CreateIndex
CREATE INDEX "notes_organization_id_owner_id_updated_at_idx" ON "notes"("organization_id", "owner_id", "updated_at");

-- CreateIndex
CREATE INDEX "notes_lead_id_idx" ON "notes"("lead_id");

-- CreateIndex
CREATE INDEX "notes_student_id_idx" ON "notes"("student_id");

-- CreateIndex
CREATE INDEX "note_revisions_note_id_version_idx" ON "note_revisions"("note_id", "version");

-- CreateIndex
CREATE INDEX "note_revisions_edited_by_id_idx" ON "note_revisions"("edited_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "admissions_lead_id_key" ON "admissions"("lead_id");

-- CreateIndex
CREATE INDEX "admissions_organization_id_admission_date_idx" ON "admissions"("organization_id", "admission_date");

-- CreateIndex
CREATE INDEX "admissions_student_id_idx" ON "admissions"("student_id");

-- CreateIndex
CREATE INDEX "admissions_service_id_idx" ON "admissions"("service_id");

-- CreateIndex
CREATE INDEX "admissions_counsellor_id_idx" ON "admissions"("counsellor_id");

-- CreateIndex
CREATE INDEX "admissions_created_by_id_idx" ON "admissions"("created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "admissions_organization_id_code_key" ON "admissions"("organization_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "password_resets_token_hash_key" ON "password_resets"("token_hash");

-- CreateIndex
CREATE INDEX "password_resets_user_id_idx" ON "password_resets"("user_id");

-- CreateIndex
CREATE INDEX "password_resets_created_by_id_idx" ON "password_resets"("created_by_id");

-- CreateIndex
CREATE INDEX "attachments_note_id_idx" ON "attachments"("note_id");

-- CreateIndex
CREATE INDEX "leads_student_id_idx" ON "leads"("student_id");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_previous_id_fkey" FOREIGN KEY ("previous_id") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "note_revisions" ADD CONSTRAINT "note_revisions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "note_revisions" ADD CONSTRAINT "note_revisions_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "note_revisions" ADD CONSTRAINT "note_revisions_edited_by_id_fkey" FOREIGN KEY ("edited_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_counsellor_id_fkey" FOREIGN KEY ("counsellor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admissions" ADD CONSTRAINT "admissions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- One active student per phone number.
CREATE UNIQUE INDEX "students_active_phone_key" ON "students" ("organization_id", "phone") WHERE "archived_at" IS NULL;
CREATE INDEX "students_name_trgm" ON "students" USING gin ("name" gin_trgm_ops);
CREATE INDEX "notes_body_trgm" ON "notes" USING gin ("body" gin_trgm_ops);

-- Backfill: one student per distinct active phone, from the latest enquiry with that number.
INSERT INTO "students" ("id", "organization_id", "code", "name", "phone", "email", "location", "college", "do_not_contact", "created_by_id", "created_at", "updated_at")
SELECT gen_random_uuid(), x.organization_id, 'STU-' || LPAD(x.n::text, 5, '0'), x.name, x.phone, x.email, x.city, x.company, x.do_not_call, x.created_by_id, x.created_at, now()
FROM (
  SELECT DISTINCT ON (l.organization_id, l.phone) l.*, DENSE_RANK() OVER (PARTITION BY l.organization_id ORDER BY l.phone) AS n
  FROM "leads" l WHERE l.merged_into_id IS NULL
  ORDER BY l.organization_id, l.phone, l.created_at DESC
) x;
UPDATE "leads" l SET "student_id" = s."id" FROM "students" s WHERE s."organization_id" = l."organization_id" AND s."phone" = l."phone" AND l."student_id" IS NULL;
INSERT INTO "counters" ("id", "organization_id", "key", "value", "created_at", "updated_at")
SELECT gen_random_uuid(), "organization_id", 'student', COUNT(*), now(), now() FROM "students" GROUP BY "organization_id"
ON CONFLICT ("organization_id", "key") DO UPDATE SET "value" = GREATEST("counters"."value", EXCLUDED."value");

-- A student may enquire about several courses, but not twice about the same course while both are active.
DROP INDEX IF EXISTS "leads_active_phone_key";
CREATE UNIQUE INDEX "leads_active_student_course_key" ON "leads" ("organization_id", "student_id", COALESCE("service_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "archived_at" IS NULL AND "merged_into_id" IS NULL;

-- Interest level from the old priority.
UPDATE "leads" SET "interest_level" = CASE "priority" WHEN 'HIGH' THEN 'HOT' WHEN 'LOW' THEN 'COLD' ELSE 'WARM' END;
