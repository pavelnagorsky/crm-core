-- Notices about group sessions (docs/companies-groups-tech.md, 8.3, 8.4). Its own file: a new enum value cannot be used
-- in the transaction that adds it.

-- AlterEnum
ALTER TYPE "BookingClientNoticeType" ADD VALUE 'STAFF_CHANGED';

-- AlterEnum
ALTER TYPE "SmsMessageKind" ADD VALUE 'SESSION_STAFF_CHANGED';
ALTER TYPE "SmsMessageKind" ADD VALUE 'SESSION_CANCELLED';
ALTER TYPE "SmsMessageKind" ADD VALUE 'SERIES_ENROLLED';
ALTER TYPE "SmsMessageKind" ADD VALUE 'SERIES_CHANGED';
ALTER TYPE "SmsMessageKind" ADD VALUE 'SERIES_ENDED';
ALTER TYPE "SmsMessageKind" ADD VALUE 'SERIES_LEFT';

-- AlterEnum
ALTER TYPE "StaffNotificationKind" ADD VALUE 'MEMBER_ABONEMENT_ENDED';
