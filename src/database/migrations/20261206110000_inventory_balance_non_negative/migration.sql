-- Stock never goes below 0 (refactoring plan, decision В3): the database guards it too.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "InventoryBalance"
    WHERE "quantityOnHand" < 0 OR "stockValue" < 0
  ) THEN
    RAISE EXCEPTION 'InventoryBalance has negative quantityOnHand or stockValue; fix the data first';
  END IF;
END $$;

ALTER TABLE "InventoryBalance"
  ADD CONSTRAINT "InventoryBalance_quantityOnHand_non_negative" CHECK ("quantityOnHand" >= 0),
  ADD CONSTRAINT "InventoryBalance_stockValue_non_negative" CHECK ("stockValue" >= 0);
