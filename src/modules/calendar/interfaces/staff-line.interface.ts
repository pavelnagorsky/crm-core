/** A line as staff requests see it (docs/booking-party-api.md). */
export interface StaffLine {
  serviceId: string;
  stage: number;
  clientShare: boolean;
}
