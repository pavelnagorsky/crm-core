/** A dialogue as it was taken. */
export interface ClientDialogGivenBack {
  /** What `takeDialog` returned. */
  period: string;
  /** At the start: a phone confirmed later changes nothing. */
  isGuest: boolean;
  startedAt: Date;
}
