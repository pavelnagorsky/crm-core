/** Facts of an active location that decide whether guests can book it online now. */
export interface LocationOpennessFacts {
  /** `bookingVisibility = PRIVATE`. */
  closed: boolean;
  hasBookableServices: boolean;
  /**
   * Work from today on, in the location's zone: a shift of an active performer, or an active resource with an
   * active service while the location has hours.
   */
  hasWork: boolean;
}
