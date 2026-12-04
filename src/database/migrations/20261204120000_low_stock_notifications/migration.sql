-- Staff notifications: stock of a product fell to or below its minimum (docs/staff-notifications-api.md).

-- AlterEnum
ALTER TYPE "StaffNotificationEvent" ADD VALUE 'LOW_STOCK';

-- AlterEnum
ALTER TYPE "StaffNotificationTopic" ADD VALUE 'LOW_STOCK';
