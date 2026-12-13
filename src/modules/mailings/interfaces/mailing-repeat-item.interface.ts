/** A service of a visit with its «Напомнить о повторе», for «Пора повторить». */
export interface MailingRepeatItem {
  serviceId: string;
  staffId: string;
  intervalDays: number | null;
}
