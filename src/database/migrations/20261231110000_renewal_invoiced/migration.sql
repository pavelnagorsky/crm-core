-- «Ждём оплату по счёту»: a request to the manager is open, the card is not charged.
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'RENEWAL_INVOICED';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'AI_RENEWAL_INVOICED';
