export interface StaffStatusImpact {
  /** Visits from now on (waiting or confirmed) with a service of the member. */
  futureBookings: number;
  /** First day whose shifts a deactivation removes, location calendar day `YYYY-MM-DD`. */
  shiftsRemovedFrom: string;
  /** The member has a cabinet login. */
  hasLogin: boolean;
  /** The login is an owner or manager one: a deactivation leaves that access. */
  keepsOwnerOrAdminRole: boolean;
  /** No visits, earnings, sales, sold certificates or abonements and reviews. */
  deletable: boolean;
  /** Seats of the plan; null when the plan has no limit. */
  seats: { used: number; limit: number } | null;
}
