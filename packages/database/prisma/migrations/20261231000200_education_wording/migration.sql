-- Education wording for existing installations. Only rows that still hold the original defaults change,
-- so names an administrator chose are kept. No rows are deleted.

-- Admission stages (keys are unchanged, so history and reports carry over).
UPDATE "pipeline_stages" AS s SET "name" = v.new_name, "updated_at" = now()
FROM (VALUES
  ('NEW_LEAD', 'New Lead', 'New Enquiry'), ('QUALIFIED', 'Qualified', 'Eligible'), ('REQUIREMENT_ANALYSIS', 'Requirement Analysis', 'Counselling Done'),
  ('DEMO_SCHEDULED', 'Demo / Meeting Scheduled', 'Demo Class / Campus Visit'), ('PROPOSAL_SENT', 'Proposal Sent', 'Fee Quotation Sent'),
  ('NEGOTIATION', 'Negotiation', 'Fee Discussion'), ('DEAL_WON', 'Deal Won', 'Admission Confirmed'), ('DEAL_LOST', 'Deal Lost', 'Not Joined')
) AS v(key, old_name, new_name)
WHERE s."key" = v.key AND s."name" = v.old_name;

-- Education enquiry sources.
INSERT INTO "lead_sources" ("id", "organization_id", "key", "name", "created_at", "updated_at")
SELECT gen_random_uuid(), o."id", v.key, v.name, now(), now()
FROM "organizations" o CROSS JOIN (VALUES
  ('walk_in', 'Walk-in'), ('youtube', 'YouTube'), ('education_fair', 'Education fair'), ('seminar', 'Seminar / workshop'),
  ('college_visit', 'School / college visit'), ('education_portal', 'Education portal')
) AS v(key, name)
ON CONFLICT ("organization_id", "key") DO NOTHING;
UPDATE "lead_sources" SET "name" = 'Referral (student / parent)', "updated_at" = now() WHERE "key" = 'referral' AND "name" = 'Referral';

-- Company name from the branding details.
UPDATE "organizations" SET "name" = 'Nexzware', "updated_at" = now() WHERE "name" = 'Nexzware TechWorks';

-- Templates: the company name becomes a placeholder, filled from Settings → Company when a message is sent.
UPDATE "message_templates" SET "body" = REPLACE("body", 'Nexzware TechWorks', '{{org_name}}'), "updated_at" = now() WHERE "body" LIKE '%Nexzware TechWorks%';
INSERT INTO "message_templates" ("id", "organization_id", "name", "channel", "body", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), o."id", v.name, v.channel::"Channel", v.body, true, now(), now()
FROM "organizations" o CROSS JOIN (VALUES
  ('Fee quotation', 'WHATSAPP', 'Hello {{first_name}}, your fee quotation for {{course}} from {{org_name}} is ready. {{agent}} will take you through it. Questions? Call or message {{org_phone}}.'),
  ('Course brochure', 'WHATSAPP', 'Hello {{first_name}}, here is the {{course}} course brochure from {{org_name}}. Visit us at {{org_address}} or see {{org_website}}.'),
  ('Admission confirmation', 'WHATSAPP', 'Congratulations {{first_name}}! Your admission to {{course}} at {{org_name}} is confirmed. Your admission letter is attached. For help: {{org_phone}} · {{org_email}}')
) AS v(name, channel, body)
ON CONFLICT ("organization_id", "name", "channel") DO NOTHING;
