/** Which emails about staff changes go to clients of a location. */
export interface ClientEmailSettings {
  staffCreated: boolean;
  staffRescheduled: boolean;
  staffCancelled: boolean;
}
