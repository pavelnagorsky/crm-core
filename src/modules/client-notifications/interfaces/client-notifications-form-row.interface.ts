import { ClientNotificationsRow } from './client-notifications-row.interface.js';

/** What the cabinet form saves: every setting of the location. */
export type ClientNotificationsFormRow = Omit<
  ClientNotificationsRow,
  'locationId'
>;
