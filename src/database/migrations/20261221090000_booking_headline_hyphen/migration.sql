-- The default headline had a spelling mistake: it was copied into every page and widget on create.
UPDATE "BookingPage" SET "headline" = 'Онлайн-запись' WHERE "headline" = 'Онлайн запись';
UPDATE "BookingWidget" SET "headline" = 'Онлайн-запись' WHERE "headline" = 'Онлайн запись';
