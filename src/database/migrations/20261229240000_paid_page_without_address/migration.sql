-- Money may come for a page whose address we have not saved: it is still money.
ALTER TABLE "ProviderOperation" DROP CONSTRAINT "ProviderOperation_page_ck";
ALTER TABLE "ProviderOperation" ADD CONSTRAINT "ProviderOperation_page_ck" CHECK (
  "kind" <> 'PAGE' OR "state" IN ('CREATED', 'NOT_STARTED', 'SUCCEEDED') OR ("externalRef" IS NOT NULL AND "pageAction" IS NOT NULL)
);
