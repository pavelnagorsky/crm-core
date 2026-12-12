/** Staff of a location as the launch screen counts it (crm-frontend docs/onboarding-plan.md). */
export interface StaffSetupFacts {
  activeCount: number;
  /** Active staff with at least one active service: clients can book them. */
  withServicesCount: number;
  /** Active staff with a photo, shown on the booking page. */
  withPhotoCount: number;
  /** The last shift date from today on, `YYYY-MM-DD`; null when nobody has shifts. */
  lastShiftDate: string | null;
}
