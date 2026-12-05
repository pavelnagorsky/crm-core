-- M1b order_idempotency (docs/refactoring-plan.md, D8, Ф1b): every keyed order operation (sale,
-- confirmation, return, payment, refund) goes through "OrderOperation" with its type and the ids
-- of what it created, so a retry gets the same response. The sale request hash moves there.
CREATE TYPE "OrderOperationType" AS ENUM ('SALE', 'CONFIRM_PRODUCT_ITEMS', 'RETURN', 'PAYMENT', 'REFUND');

ALTER TABLE "OrderOperation"
  ALTER COLUMN "operationType" TYPE "OrderOperationType" USING "operationType"::"OrderOperationType",
  ADD COLUMN "resultRef" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "Order" DROP COLUMN "creationRequestHash";
