/** Something a booking write did that the caller did not ask for in so many words. */
export enum BookingWriteWarning {
  /** A new line length reset the custom price of the line (docs/resources-rental-tech.md, 8.6). */
  CUSTOM_PRICE_RESET = 'CUSTOM_PRICE_RESET',
}
