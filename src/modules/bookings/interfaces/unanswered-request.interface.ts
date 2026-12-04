/** A request of the day still PENDING when its start time has passed. */
export interface UnansweredRequest {
  bookingId: string;
  /** Users of the masters of the request (for «Мои записи»). */
  staffUserIds: string[];
  clientName: string | null;
  startAt: string;
}
