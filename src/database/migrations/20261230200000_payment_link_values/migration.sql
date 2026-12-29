-- Values of enums are usable only after the commit: apart from the tables that use them.
ALTER TYPE "BillingActorRole" ADD VALUE 'PAYER';
ALTER TYPE "SubscriptionEventType" ADD VALUE 'PAYMENT_LINK_CREATED';
ALTER TYPE "SubscriptionEventType" ADD VALUE 'PAYMENT_LINK_REVOKED';
