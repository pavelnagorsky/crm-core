/** Somebody with free time on the day. */
export interface InviteStaff {
  id: string;
  name: string;
  free: { from: string; to: string }[];
}
