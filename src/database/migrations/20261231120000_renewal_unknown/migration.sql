-- «Не знаем, прошла ли оплата»: the provider has not told for a day how the charge ended.
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'RENEWAL_UNKNOWN';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'AI_RENEWAL_UNKNOWN';
