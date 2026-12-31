-- Universal enquiry CRM. Additive only: new nullable columns, a visibility flag for sources and neutral wording.
-- Names an administrator changed are kept (only rows still holding the earlier defaults are renamed). No rows are deleted.

ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "enquiry_type" TEXT;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "custom_product" TEXT;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "pincode" TEXT;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "preferred_contact" TEXT;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "preferred_call_time" TEXT;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX IF NOT EXISTS "leads_organization_id_enquiry_type_idx" ON "leads"("organization_id", "enquiry_type");

ALTER TABLE "lead_sources" ADD COLUMN IF NOT EXISTS "hidden" BOOLEAN NOT NULL DEFAULT false;

-- Sources every business uses. Existing keys are left as they are.
INSERT INTO "lead_sources" ("id", "organization_id", "key", "name", "created_at", "updated_at")
SELECT gen_random_uuid(), o."id", v.key, v.name, now(), now()
FROM "organizations" o CROSS JOIN (VALUES
  ('incoming_call', 'Incoming Call'), ('outgoing_call', 'Outgoing Call'), ('whatsapp', 'WhatsApp'), ('website', 'Website'),
  ('facebook', 'Facebook'), ('instagram', 'Instagram'), ('google_ads', 'Google Ads'), ('email', 'Email'),
  ('walk_in', 'Walk-in'), ('referral', 'Referral'), ('other', 'Other')
) AS v(key, name)
ON CONFLICT ("organization_id", "key") DO NOTHING;
UPDATE "lead_sources" SET "name" = 'Incoming Call', "updated_at" = now() WHERE "key" = 'incoming_call' AND "name" = 'Incoming call';
UPDATE "lead_sources" SET "name" = 'Referral', "updated_at" = now() WHERE "key" = 'referral' AND "name" = 'Referral (student / parent)';
-- Education-only sources stay on the enquiries that use them, but are no longer offered in forms. An admin can show them again.
UPDATE "lead_sources" SET "hidden" = true, "updated_at" = now()
WHERE "key" IN ('education_fair', 'seminar', 'college_visit', 'education_portal')
  AND "name" IN ('Education fair', 'Seminar / workshop', 'School / college visit', 'Education portal');

-- Stage names (keys are unchanged, so history and reports carry over).
UPDATE "pipeline_stages" AS s SET "name" = v.new_name, "updated_at" = now()
FROM (VALUES
  ('QUALIFIED', 'Eligible', 'Qualified'), ('REQUIREMENT_ANALYSIS', 'Counselling Done', 'Requirement Discussed'),
  ('DEMO_SCHEDULED', 'Demo Class / Campus Visit', 'Demo / Site Visit'), ('PROPOSAL_SENT', 'Fee Quotation Sent', 'Quotation Sent'),
  ('NEGOTIATION', 'Fee Discussion', 'Price Discussion'), ('DEAL_WON', 'Admission Confirmed', 'Converted'), ('DEAL_LOST', 'Not Joined', 'Lost')
) AS v(key, old_name, new_name)
WHERE s."key" = v.key AND s."name" = v.old_name;
