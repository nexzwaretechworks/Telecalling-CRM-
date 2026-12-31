-- Courses: what a brochure and a fee quotation show.
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "duration" TEXT;
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "mode" TEXT;
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "eligibility" TEXT;
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "syllabus" TEXT;
ALTER TABLE "services" ADD COLUMN IF NOT EXISTS "highlights" TEXT;
