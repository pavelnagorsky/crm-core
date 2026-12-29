/** How late the client is. */
export interface LateChoice {
  do: 'lateBy';
  bookingId: string;
  minutes: number;
}
