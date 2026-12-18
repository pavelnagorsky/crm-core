/** Performers of a location as the launch screen counts them (crm-frontend docs/onboarding-plan.md), by kind. */
export interface StaffSetupFacts {
  people: {
    activeCount: number;
    /** Active people with at least one active service: clients can book them. */
    withServicesCount: number;
    /** Active people with a photo, shown on the booking page. Resources need none. */
    withPhotoCount: number;
    /** The last shift date of a person from today on, `YYYY-MM-DD`; null when nobody has shifts. */
    lastShiftDate: string | null;
  };
  resources: {
    activeCount: number;
    /** Active resources with at least one active service: they work by the location hours. */
    withServicesCount: number;
  };
}
