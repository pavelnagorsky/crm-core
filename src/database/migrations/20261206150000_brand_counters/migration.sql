-- Serial numbers of certificates and abonements move off the Brand row to their own table
-- (CLAUDE.md, «Lock order»): a sale used to UPDATE "Brand" while every booking and
-- stock write holds it FOR SHARE, which deadlocked and made sales wait for open bookings.
CREATE TYPE "BrandCounterKind" AS ENUM ('CERTIFICATE', 'ABONEMENT');

CREATE TABLE "BrandCounter" (
    "brandId" TEXT NOT NULL,
    "kind" "BrandCounterKind" NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "BrandCounter_pkey" PRIMARY KEY ("brandId", "kind")
);

ALTER TABLE "BrandCounter" ADD CONSTRAINT "BrandCounter_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "BrandCounter" ("brandId", "kind", "value")
SELECT "id", 'CERTIFICATE'::"BrandCounterKind", "lastCertificateNumber"
FROM "Brand" WHERE "lastCertificateNumber" > 0;

INSERT INTO "BrandCounter" ("brandId", "kind", "value")
SELECT "id", 'ABONEMENT'::"BrandCounterKind", "lastAbonementNumber"
FROM "Brand" WHERE "lastAbonementNumber" > 0;

ALTER TABLE "Brand" DROP COLUMN "lastCertificateNumber",
DROP COLUMN "lastAbonementNumber";
