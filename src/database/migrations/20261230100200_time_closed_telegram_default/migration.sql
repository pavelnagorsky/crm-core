-- A migration of its own: a new enum value can be used only after the migration that adds it is committed.
ALTER TABLE "StaffNotificationSettings" ALTER COLUMN "telegram" SET DEFAULT ARRAY['NEW', 'REQUESTED', 'REQUESTS_UNANSWERED', 'CHANGED', 'CANCELLED', 'REVIEW', 'SMS_FAILED', 'SMS_SERVICE', 'SMS_BALANCE', 'SUBSCRIPTION', 'CLIENT_WAITING', 'TIME_CLOSED']::"StaffNotificationTopic"[];
