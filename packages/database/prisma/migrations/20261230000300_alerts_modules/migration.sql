-- Automated alerts: a log that also prevents duplicates, and approved leave for inactivity rules.
CREATE TABLE "alert_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "alert_logs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "alert_logs_organization_id_kind_key_key" ON "alert_logs"("organization_id", "kind", "key");
CREATE INDEX "alert_logs_organization_id_created_at_idx" ON "alert_logs"("organization_id", "created_at");
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "leaves" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "reason" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "leaves_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "leaves_organization_id_start_date_end_date_idx" ON "leaves"("organization_id", "start_date", "end_date");
CREATE INDEX "leaves_user_id_idx" ON "leaves"("user_id");
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
