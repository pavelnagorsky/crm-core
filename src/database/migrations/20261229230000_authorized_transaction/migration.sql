-- The one transaction a provider was allowed to take money by: another card on the same page is refused.
ALTER TABLE "ProviderOperation" ADD COLUMN "authorizedUid" VARCHAR(128);
