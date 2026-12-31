-- One active lead per phone number and organization. Archived and merged leads are ignored.
CREATE UNIQUE INDEX "leads_active_phone_key" ON "leads" ("organization_id", "phone") WHERE "archived_at" IS NULL AND "merged_into_id" IS NULL;

-- One open call per employee and one live call per lead: blocks duplicate dialing at the database level.
CREATE UNIQUE INDEX "call_logs_open_user_key" ON "call_logs" ("user_id") WHERE "state" IN ('DIALING','RINGING','CONNECTED','ON_HOLD','TRANSFERRING','AFTER_CALL_WORK') AND "user_id" IS NOT NULL;
CREATE UNIQUE INDEX "call_logs_live_lead_key" ON "call_logs" ("lead_id") WHERE "state" IN ('DIALING','RINGING','CONNECTED','ON_HOLD','TRANSFERRING') AND "lead_id" IS NOT NULL;

-- Fast "contains" search on names, companies, phones and emails.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "leads_name_trgm" ON "leads" USING gin ("name" gin_trgm_ops);
CREATE INDEX "leads_company_trgm" ON "leads" USING gin ("company" gin_trgm_ops);
CREATE INDEX "leads_phone_trgm" ON "leads" USING gin ("phone" gin_trgm_ops);

ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_paid_range" CHECK ("paid" >= 0 AND "paid" <= "total");

-- History tables are append-only. Retention jobs opt in with: SET LOCAL app.allow_purge = 'on'.
CREATE FUNCTION forbid_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.allow_purge', true) = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END $$;
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION forbid_history_change();
CREATE TRIGGER follow_up_history_append_only BEFORE UPDATE OR DELETE ON "follow_up_history" FOR EACH ROW EXECUTE FUNCTION forbid_history_change();
CREATE TRIGGER deal_stage_history_append_only BEFORE UPDATE OR DELETE ON "deal_stage_history" FOR EACH ROW EXECUTE FUNCTION forbid_history_change();
