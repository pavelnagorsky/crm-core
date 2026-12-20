/**
 * What an edit changed in a booking: `changed` of `booking.updated` and `booking.rescheduled`.
 * Subscribers sync only what they depend on.
 */
export enum BookingChange {
  /** Start, end or the times of the items, or the custom time flag. */
  TIME = 'time',
  STAFF = 'staff',
  SERVICES = 'services',
  /** The length of a line (an hourly service extended or shortened). */
  DURATION = 'duration',
  /** The guests of a resource line (docs/resources-rental-tech.md, 6), even when the price stays. */
  PEOPLE = 'people',
  /** Any price layer of an item, its custom price or abonement visit price. */
  PRICE = 'price',
  /** The discount choice of an item or the discounts applied to it. */
  DISCOUNT = 'discount',
  /** The abonement an item goes by, or its abonement choice. */
  ABONEMENT = 'abonement',
  PROMO_CODE = 'promoCode',
  CERTIFICATE = 'certificate',
  /** A participant moved to another group session. */
  GROUP_SESSION = 'groupSession',
  /** The booking moved to another client (or became anonymous). */
  CLIENT = 'client',
  /** The client contact snapshot: name, phone, email. */
  CONTACT = 'contact',
  NOTES = 'notes',
  SOURCE = 'source',
}
