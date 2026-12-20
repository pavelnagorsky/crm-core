-- The waitlist of group sessions (docs/companies-groups-tech.md, 8.2-8.4). Its own file: a new enum value cannot be
-- used in the transaction that adds it.

-- AlterEnum
ALTER TYPE "BookingClientNoticeType" ADD VALUE 'WAITLIST_ENROLLED';

-- AlterEnum
ALTER TYPE "SmsMessageKind" ADD VALUE 'WAITLIST_ENROLLED';

-- AlterEnum
ALTER TYPE "StaffNotificationKind" ADD VALUE 'WAITLIST_ENROLLED';
