import { StaffNotification } from '@prisma/client';

export interface StaffNotificationPage {
  items: StaffNotification[];
  nextCursor: string | null;
}
