-- New topics of stage B are on by default, as for people without saved settings. A migration of
-- its own: new enum values can be used only after the migration that adds them is committed.
UPDATE "StaffNotificationSettings"
SET "inApp" = "inApp" || ARRAY['VISITS_LEFT_OPEN', 'SMS_BALANCE', 'TRANSFERS', 'SCHEDULE_ENDING', 'CERTIFICATES', 'TEAM', 'SUBSCRIPTION']::"StaffNotificationTopic"[],
    "email" = "email" || ARRAY['VISITS_LEFT_OPEN', 'SMS_BALANCE', 'TRANSFERS', 'SCHEDULE_ENDING', 'CERTIFICATES', 'TEAM', 'SUBSCRIPTION']::"StaffNotificationTopic"[];
