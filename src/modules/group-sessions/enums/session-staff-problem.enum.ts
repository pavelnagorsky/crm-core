/** Why the staff member of a future session may not lead it (docs/companies-groups-tech.md, 5 and 6.1). */
export enum SessionStaffProblem {
  /** A visit, a block or another session at the same time. */
  BUSY = 'BUSY',
  /** The staff member is no longer active. */
  INACTIVE = 'INACTIVE',
  /** The service was taken from the staff member. */
  NOT_PERFORMING = 'NOT_PERFORMING',
}
