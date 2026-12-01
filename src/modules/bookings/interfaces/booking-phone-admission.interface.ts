/** How an online booking passed the phone check. */
export interface BookingPhoneAdmission {
  /** A request without the SMS code. */
  unverified: boolean;
  requestIp: string | null;
}
