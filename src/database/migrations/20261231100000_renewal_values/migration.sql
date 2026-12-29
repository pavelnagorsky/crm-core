-- Charges of saved cards: letters, history and «Требует внимания».
ALTER TYPE "SubscriptionEventType" ADD VALUE 'RENEWAL_ENABLED';
ALTER TYPE "SubscriptionEventType" ADD VALUE 'RENEWAL_DISABLED';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'RENEWAL_UPCOMING';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'RENEWAL_FAILED';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'RENEWAL_PRICE_CHANGED';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'AI_RENEWAL_UPCOMING';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'AI_RENEWAL_FAILED';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'AI_RENEWAL_PRICE_CHANGED';
ALTER TYPE "PlatformAttentionReason" ADD VALUE 'CHARGE_UNKNOWN';
