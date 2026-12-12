/** Why the booking page cannot be published now, in the order the publish check meets them. */
export enum BookingPublishBlocker {
  CLOSED = 'CLOSED',
  NO_SERVICES = 'NO_SERVICES',
  NO_SCHEDULE = 'NO_SCHEDULE',
}
