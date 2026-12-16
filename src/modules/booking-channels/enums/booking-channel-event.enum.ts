export enum BookingChannelEvent {
  VIEW = 'VIEW',
  FORM_OPEN = 'FORM_OPEN',
  /** The guest picked a service or a bundle, once per page load. Counted only in the traffic stats. */
  SERVICE_SELECT = 'SERVICE_SELECT',
  /** The guest picked a time, once per page load. Counted only in the traffic stats. */
  SLOT_SELECT = 'SLOT_SELECT',
  /**
   * The guest picked a location on the location step of a network channel. Counted in the channel
   * totals and as a view of the picked location in the traffic stats: its form opens.
   */
  BRANCH_SELECT = 'BRANCH_SELECT',
}
