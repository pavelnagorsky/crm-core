-- Pay for a group session (docs/companies-groups-tech.md, 2.4). Its own file: a new enum value cannot be used in the
-- transaction that adds it.

-- AlterEnum
ALTER TYPE "StaffEarningSource" ADD VALUE 'GROUP_SESSION';

-- AlterEnum
ALTER TYPE "StaffEarningType" ADD VALUE 'GROUP_SESSION_RATE';
ALTER TYPE "StaffEarningType" ADD VALUE 'GROUP_ATTENDEE_RATE';

-- AlterEnum
ALTER TYPE "EarningChangeReason" ADD VALUE 'GROUP_SESSION_CHANGED';
