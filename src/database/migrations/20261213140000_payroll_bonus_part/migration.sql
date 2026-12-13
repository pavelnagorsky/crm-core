-- Loyalty stage 2, section 13: a pay scheme may leave the bonus-paid part out of the commission base.
ALTER TABLE "StaffCompensationPlan" ADD COLUMN "excludeBonusPaidPart" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StaffEarning" ADD COLUMN "bonusPaidAmount" DECIMAL(12,2);
