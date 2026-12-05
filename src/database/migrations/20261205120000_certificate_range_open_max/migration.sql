-- A RANGE template may have no maxAmount: a sale is then capped only by the platform maximum.
ALTER TABLE "CertificateTemplate" DROP CONSTRAINT "CertificateTemplate_amount_check";
ALTER TABLE "CertificateTemplate" ADD CONSTRAINT "CertificateTemplate_amount_check"
  CHECK (
    ("amountType" = 'FIXED' AND "amount" > 0 AND "minAmount" IS NULL AND "maxAmount" IS NULL)
    OR ("amountType" = 'RANGE' AND "amount" IS NULL AND "minAmount" > 0
        AND ("maxAmount" IS NULL OR "maxAmount" > "minAmount"))
  );
