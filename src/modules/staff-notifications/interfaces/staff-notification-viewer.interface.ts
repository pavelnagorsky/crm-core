/** A recipient as a definition sees them when it writes their row. */
export interface StaffNotificationViewer {
  userId: string;
  /**
   * They get it whole: by access (`byAccess`) or as «Все записи филиала» (`toAll`). Otherwise only
   * as a master (`own`) or a named person (`named`): a definition may show them their part only.
   */
  whole: boolean;
}
