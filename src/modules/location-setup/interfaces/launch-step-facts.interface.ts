export interface LaunchStepFacts {
  servicesCount: number;
  /** Active people with at least one service. */
  staffWithServicesCount: number;
  /** The last shift day of a person from today on; null without shifts. */
  scheduleUntil: string | null;
  /** Active resources with at least one service. */
  resourcesWithServicesCount: number;
  /** The location has hours: the week or open special hours ahead. */
  hasHours: boolean;
  /** A group session is ahead. */
  hasUpcomingSessions: boolean;
}
