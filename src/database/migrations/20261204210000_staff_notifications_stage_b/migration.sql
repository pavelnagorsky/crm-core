-- Staff notifications, stage B: subscription, open visits, schedule ending, SMS balance, transfers,
-- invitations, expiring certificates.
ALTER TYPE "StaffNotificationKind" ADD VALUE 'SUBSCRIPTION_NOTICE';
ALTER TYPE "StaffNotificationKind" ADD VALUE 'VISITS_LEFT_OPEN';
ALTER TYPE "StaffNotificationKind" ADD VALUE 'SCHEDULE_ENDING';
ALTER TYPE "StaffNotificationKind" ADD VALUE 'SMS_BALANCE_LOW';
ALTER TYPE "StaffNotificationKind" ADD VALUE 'TRANSFER_RECEIVED';
ALTER TYPE "StaffNotificationKind" ADD VALUE 'TRANSFER_CANCELLED';
ALTER TYPE "StaffNotificationKind" ADD VALUE 'INVITATION_ACCEPTED';
ALTER TYPE "StaffNotificationKind" ADD VALUE 'CERTIFICATES_EXPIRING';

-- In the order of the «Мои» table.
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'VISITS_LEFT_OPEN' AFTER 'CLIENT_CONFIRMED';
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'SMS_BALANCE' AFTER 'SMS_SERVICE';
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'TRANSFERS' AFTER 'LOW_STOCK';
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'SCHEDULE_ENDING' AFTER 'TRANSFERS';
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'CERTIFICATES' AFTER 'SCHEDULE_ENDING';
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'TEAM' AFTER 'CERTIFICATES';
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'SUBSCRIPTION' AFTER 'TEAM';
