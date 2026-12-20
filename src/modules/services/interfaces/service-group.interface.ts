import { DurationMode, ServiceKind, StaffKind } from '@prisma/client';

/** What the group rule of a service looks at (docs/companies-groups-tech.md, 2.2). */
export interface ServiceGroup {
  kind: ServiceKind;
  performerKind: StaffKind;
  durationMode: DurationMode;
  maxPartySize: number | null;
  /** GROUP: seats of a session by default. */
  groupSeats: number | null;
  /** GROUP: seats in one booking. */
  seatsPerBooking: number | null;
}
