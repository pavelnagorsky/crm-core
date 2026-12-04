-- «Визиты не закрыты» becomes «Заявки без ответа»: confirmed visits complete by themselves, only
-- pending requests stay open. A rename keeps saved settings and rows; the place in the enum does
-- not matter, the order of the «Мои» table comes from the schema.
ALTER TYPE "StaffNotificationKind" RENAME VALUE 'VISITS_LEFT_OPEN' TO 'REQUESTS_UNANSWERED';
ALTER TYPE "StaffNotificationTopic" RENAME VALUE 'VISITS_LEFT_OPEN' TO 'REQUESTS_UNANSWERED';
