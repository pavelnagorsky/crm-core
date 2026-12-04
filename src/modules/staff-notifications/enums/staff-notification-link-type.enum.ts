/** Where a click on a notification leads. */
export enum StaffNotificationLinkType {
  /** The booking card. */
  BOOKING = 'BOOKING',
  /** Reviews of the location: a review without a booking. */
  REVIEWS = 'REVIEWS',
  /** The stock of the location with the «Мало» filter. */
  INVENTORY_LOW_STOCK = 'INVENTORY_LOW_STOCK',
  /** The SMS connection of the location («Уведомления»). */
  SMS_CONNECTION = 'SMS_CONNECTION',
}
