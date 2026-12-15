-- Owner request for the «Сеть» plan (crm-frontend docs/custom-plan-request-plan.md). The new event value is not used in
-- this migration, so it may be added in the same transaction.

ALTER TYPE "SubscriptionEventType" ADD VALUE 'CUSTOM_PLAN_REQUESTED';

ALTER TABLE "Subscription"
    ADD COLUMN "customPlanRequestedAt" TIMESTAMP(3),
    ADD COLUMN "customPlanRequestComment" VARCHAR(1000);
