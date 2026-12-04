export interface StaffNotificationUnread {
  locationId: string;
  /** Rows of the location: the dot on the location switcher. */
  count: number;
  /** With the rows of its brand: the bell of the location. */
  total: number;
}
