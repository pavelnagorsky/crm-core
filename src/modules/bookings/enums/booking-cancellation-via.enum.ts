/** How a visit was cancelled: by the client link (the client did it) or in the cabinet. */
export enum BookingCancellationVia {
  CLIENT_LINK = 'CLIENT_LINK',
  STAFF = 'STAFF',
}
