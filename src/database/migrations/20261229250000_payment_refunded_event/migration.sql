-- Apart from its first use: a new value cannot be used in the transaction that adds it.
ALTER TYPE "SubscriptionEventType" ADD VALUE 'PAYMENT_REFUNDED';
