-- Saved «Мои» settings get the new topic on in both channels, like people without saved settings.
-- A separate migration: a new enum value can be used only after the one that adds it commits.
UPDATE "StaffNotificationSettings"
SET "inApp" = array_append("inApp", 'LOW_STOCK'::"StaffNotificationTopic"),
    "email" = array_append("email", 'LOW_STOCK'::"StaffNotificationTopic")
WHERE NOT ('LOW_STOCK'::"StaffNotificationTopic" = ANY ("inApp"));
