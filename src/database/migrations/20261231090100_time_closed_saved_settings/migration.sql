-- A channel without topics was switched off by the person, it stays so.
-- «Мастер закрыл время» for those who saved their settings before the topic: on where a new person has it on.
UPDATE "StaffNotificationSettings" SET "inApp" = array_append("inApp", 'TIME_CLOSED') WHERE cardinality("inApp") > 0 AND NOT 'TIME_CLOSED' = ANY("inApp");
UPDATE "StaffNotificationSettings" SET "email" = array_append("email", 'TIME_CLOSED') WHERE cardinality("email") > 0 AND NOT 'TIME_CLOSED' = ANY("email");
UPDATE "StaffNotificationSettings" SET "telegram" = array_append("telegram", 'TIME_CLOSED') WHERE cardinality("telegram") > 0 AND NOT 'TIME_CLOSED' = ANY("telegram");
