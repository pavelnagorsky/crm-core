/** A new «Напомнить о повторе» of one service; null - no reminder. */
export interface ServiceRepeatIntervalInput {
  serviceId: string;
  repeatIntervalDays: number | null;
}
