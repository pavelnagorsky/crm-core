export interface LaunchStepFacts {
  servicesCount: number;
  staffWithServicesCount: number;
  /** The last shift day from today on; null without shifts. */
  scheduleUntil: string | null;
}
