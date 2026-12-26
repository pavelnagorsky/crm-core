import { LocationClientNotifications } from '@prisma/client';

/** Settings of a location, saved or the defaults. */
export type ClientNotificationsRow = Omit<
  LocationClientNotifications,
  'updatedAt'
>;
