/** Whether a notice can reach the client: the visit start and the client's contacts. */
export interface BookingNoticeContact {
  startAt: Date;
  clientEmail: string | null;
  clientPhone: string | null;
}
