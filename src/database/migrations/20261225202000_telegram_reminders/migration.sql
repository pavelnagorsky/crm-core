-- Reminders in the salon's bot: free, so they are on from the start. SMS ones ("enabled") stay as they are.
-- Rules that work by SMS work in Telegram too.
UPDATE "LocationSmsReminder" SET "telegram" = true WHERE "enabled";

-- Nobody uses any: the one a day before is turned on.
UPDATE "LocationSmsReminder" r SET "telegram" = true
WHERE r."kind" = 'DAYS_AT_TIME' AND r."days" = 1
  AND NOT EXISTS (SELECT 1 FROM "LocationSmsReminder" o WHERE o."locationId" = r."locationId" AND o."enabled");

-- No such rule: it is added while there is room for it (three at most).
INSERT INTO "LocationSmsReminder" ("id", "locationId", "position", "enabled", "telegram", "kind", "days", "time")
SELECT gen_random_uuid()::text, l."id", COALESCE(max(r."position"), 0) + 1, false, true, 'DAYS_AT_TIME', 1, '12:00'
FROM "Location" l LEFT JOIN "LocationSmsReminder" r ON r."locationId" = l."id"
GROUP BY l."id"
HAVING count(r."id") FILTER (WHERE r."telegram") = 0 AND COALESCE(max(r."position"), 0) < 3;
