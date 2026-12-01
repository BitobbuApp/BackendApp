-- AlterTable: extend user_onboarding_status with granular status, last_step, replay_count and timestamps
ALTER TABLE "user_onboarding_status"
ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) NOT NULL DEFAULT 'not_started',
ADD COLUMN IF NOT EXISTS "last_step" SMALLINT NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "replay_count" SMALLINT NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "dismissed_at" TIMESTAMPTZ(6),
ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMPTZ(6);

-- Backfill existing rows already marked as completed
UPDATE "user_onboarding_status"
SET "status" = 'completed',
    "completed_at" = COALESCE("completed_at", "updated_at")
WHERE "has_completed_tutorial" = true AND "status" = 'not_started';

-- CreateIndex: fast lookup by user_id and company_id
CREATE INDEX IF NOT EXISTS "user_onboarding_status_user_id_company_id_idx"
ON "user_onboarding_status"("user_id", "company_id");

