-- The program scope at payment time on a BONUS payment record (docs/loyalty-stage2-api.md, section 6):
-- the bonus share of the lines is computed by it, so a later change of the program does not move master pay.
ALTER TABLE "Payment" ADD COLUMN "bonusSpendScope" "BonusSpendScope";

UPDATE "Payment" p SET "bonusSpendScope" = COALESCE(
  (SELECT bp."bonusSpendScope" FROM "Location" l JOIN "LoyaltyBonusProgram" bp ON bp."brandId" = l."brandId" WHERE l.id = p."locationId"),
  'SERVICES')
WHERE p.method = 'BONUS' AND p.type = 'PAYMENT';

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_bonus_scope_check"
  CHECK (("bonusSpendScope" IS NOT NULL) = ("method" = 'BONUS' AND "type" = 'PAYMENT'));
