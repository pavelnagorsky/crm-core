-- The version a folded staff notice baseline was taken before (docs/client-notice-state-plan.md, part 5).
ALTER TABLE "StaffNotification" ADD COLUMN "baselineVersion" INTEGER;
