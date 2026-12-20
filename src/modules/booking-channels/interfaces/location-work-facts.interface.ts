/** What makes an active location work from today on, in its own zone (docs/companies-groups-tech.md, 4.2). */
export interface LocationWorkFacts {
  /** An active performer has an own shift. */
  hasShifts: boolean;
  /** An active resource has an active service: it works by the location hours. */
  hasBookableResources: boolean;
  /** The location has hours: the week or open special hours ahead. */
  hasHours: boolean;
  /** A scheduled group session is ahead. */
  hasUpcomingSessions: boolean;
}
