export interface BookingCreatedItemPayload {
  serviceName: string;
  staffName: string;
  price: string;
  /** A line of a guest of the company, not of the client. */
  guest?: true;
}
