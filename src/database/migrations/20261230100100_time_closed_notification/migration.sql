-- «Мастер закрыл время». Saved settings get the topic in the next release: the code before this one cannot read it.
ALTER TYPE "StaffNotificationKind" ADD VALUE 'TIME_CLOSED';
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'TIME_CLOSED' AFTER 'SCHEDULE_ENDING';
