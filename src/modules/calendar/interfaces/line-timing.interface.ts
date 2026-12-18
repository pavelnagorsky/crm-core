/**
 * How long a line takes (docs/resources-rental-tech.md, 5.1): the service, which must fit in the shift, and the
 * buffer after it, cut by the end of the shift.
 */
export interface LineTiming {
  serviceMinutes: number;
  bufferMinutes: number;
}
