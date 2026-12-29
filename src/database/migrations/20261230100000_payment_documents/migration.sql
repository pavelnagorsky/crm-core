-- Documents of the payments: made once and kept.
CREATE TYPE "PaymentDocumentKind" AS ENUM ('CONFIRMATION', 'ACT', 'REFUND', 'RECEIPT');

CREATE TABLE "PaymentDocument" (
  "id" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "kind" "PaymentDocumentKind" NOT NULL,
  "subjectId" TEXT NOT NULL,
  "content" JSONB,
  "storageKey" VARCHAR(512) NOT NULL,
  "mimeType" VARCHAR(100) NOT NULL,
  "sha256" VARCHAR(64) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentDocument_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentDocument_kind_subjectId_key" ON "PaymentDocument"("kind", "subjectId");
CREATE INDEX "PaymentDocument_paymentId_idx" ON "PaymentDocument"("paymentId");
ALTER TABLE "PaymentDocument" ADD CONSTRAINT "PaymentDocument_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- «Требует внимания» looks for money nobody has decided about: there is little of it among many movements.
CREATE INDEX "ProviderTransaction_unresolved_idx" ON "ProviderTransaction" ("paymentId")
  WHERE "resolution" IS NULL AND ("decision" = 'NOT_APPLIED' OR "kind" <> 'PAYMENT');
