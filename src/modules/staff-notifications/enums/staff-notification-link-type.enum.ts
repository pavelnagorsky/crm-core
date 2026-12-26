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
  /** The subscription of the brand. */
  BILLING = 'BILLING',
  /** The calendar of the location on a day. */
  CALENDAR_DAY = 'CALENDAR_DAY',
  /** The «График» tab of a master, or the staff list of the location. */
  STAFF_SCHEDULE = 'STAFF_SCHEDULE',
  /** A stock document. */
  INVENTORY_DOCUMENT = 'INVENTORY_DOCUMENT',
  /** A person of the team. */
  TEAM_MEMBER = 'TEAM_MEMBER',
  /** Certificates sold by the location that expire soon. */
  CERTIFICATES_EXPIRING = 'CERTIFICATES_EXPIRING',
  /** Abonements sold by the location that expire soon. */
  ABONEMENTS_EXPIRING = 'ABONEMENTS_EXPIRING',
  /** A chat of the bot in «Диалоги». */
  CLIENT_DIALOG = 'CLIENT_DIALOG',
  /** «Бот в Telegram» of the brand. */
  CLIENT_BOT = 'CLIENT_BOT',
}
