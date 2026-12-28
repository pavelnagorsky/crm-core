-- Open prices of «Сеть»: «Команда» holds 4 seats, three standard plans follow it, more than 45 seats is still
-- a request (`network`, CUSTOM). Branches are not limited: seats are counted over the whole brand.
UPDATE "BillingPlan" SET "staffLimit" = 4, "updatedAt" = CURRENT_TIMESTAMP WHERE "code" = 'team';
UPDATE "BillingPlan" SET "position" = 6, "updatedAt" = CURRENT_TIMESTAMP WHERE "code" = 'network';

INSERT INTO "BillingPlan" ("id", "code", "name", "position", "pricingMode", "staffLimit", "locationLimit", "aiMonthlyRequests", "updatedAt") VALUES
    (gen_random_uuid()::text, 'network-8', 'Сеть до 8', 3, 'STANDARD', 8, NULL, 1500, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'network-15', 'Сеть до 15', 4, 'STANDARD', 15, NULL, 2000, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'network-45', 'Сеть до 45', 5, 'STANDARD', 45, NULL, 3000, CURRENT_TIMESTAMP);

INSERT INTO "BillingPlanPrice" ("id", "planId", "countryCode", "currency", "billingPeriod", "amount", "effectiveFrom")
SELECT gen_random_uuid()::text, p."id", 'BY', 'BYN', v."period"::"BillingPeriod", v."amount", DATE_TRUNC('day', CURRENT_TIMESTAMP)
FROM (VALUES
    ('network-8', 'MONTH', 109.00),
    ('network-8', 'YEAR', 1090.00),
    ('network-15', 'MONTH', 199.00),
    ('network-15', 'YEAR', 1990.00),
    ('network-45', 'MONTH', 379.00),
    ('network-45', 'YEAR', 3790.00)
) AS v("code", "period", "amount")
JOIN "BillingPlan" p ON p."code" = v."code";
