/** A line of a visit before staff and time: which selected service, its stage, whose it is. */
export interface PlannedLine {
  /** Index of the service in the selection (services in order, or the bundle items). */
  service: number;
  stage: number;
  /** The contact's own line; false - a guest of the company. */
  clientShare: boolean;
}
