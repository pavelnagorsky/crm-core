-- Location reports of sold certificates and abonements filter by the sale location: without it they scan every brand.
CREATE INDEX "LoyaltyAccount_soldLocationId_type_idx" ON "LoyaltyAccount"("soldLocationId", "type");
