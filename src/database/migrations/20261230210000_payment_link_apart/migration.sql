-- A payment begun by a link stands beside the request of the business itself. Of a link there is one: _link_pending.
DROP INDEX "SubscriptionPayment_one_pending";
CREATE UNIQUE INDEX "SubscriptionPayment_one_pending" ON "SubscriptionPayment" ("subscriptionId", "purpose")
  WHERE "status" = 'PENDING' AND "purpose" <> 'OTHER' AND "linkId" IS NULL;
