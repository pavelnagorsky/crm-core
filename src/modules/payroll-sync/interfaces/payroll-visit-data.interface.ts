/** What the payroll sync reads of a booking event: the visit and the group sessions it took seats in. */
export interface PayrollVisitData {
  bookingId: string;
  before?: { groupSessionId: string | null };
  after?: { groupSessionId: string | null };
}
