-- Apart from the next one: a value of an enum cannot be used in the transaction that adds it.
ALTER TYPE "SubscriptionPaymentPurpose" ADD VALUE 'OTHER';
