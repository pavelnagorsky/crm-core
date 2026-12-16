/** Facts of an active location that decide whether guests can book it online now. */
export interface LocationOpennessFacts {
  /** `bookingVisibility = PRIVATE`. */
  closed: boolean;
  hasBookableServices: boolean;
  /** A shift of an active staff member from today on, in the location's zone. */
  hasShifts: boolean;
}
