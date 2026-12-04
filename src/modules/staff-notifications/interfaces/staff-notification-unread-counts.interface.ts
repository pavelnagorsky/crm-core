/** Unread delivered rows of a person: of each location and of each brand (rows without a location). */
export interface StaffNotificationUnreadCounts {
  byLocation: Map<string, number>;
  byBrand: Map<string, number>;
}
