-- Delivery tracking for browser push subscriptions: last success, last failure and a failure counter
-- that lets the worker drop subscriptions which keep failing.
ALTER TABLE "push_subscriptions"
  ADD COLUMN "user_agent" TEXT,
  ADD COLUMN "last_success_at" TIMESTAMP(3),
  ADD COLUMN "last_failure_at" TIMESTAMP(3),
  ADD COLUMN "last_error" TEXT,
  ADD COLUMN "failure_count" INTEGER NOT NULL DEFAULT 0;
