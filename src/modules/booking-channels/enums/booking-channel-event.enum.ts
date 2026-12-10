export enum BookingChannelEvent {
  VIEW = 'VIEW',
  FORM_OPEN = 'FORM_OPEN',
  /** The guest picked a service or a bundle, once per page load. Counted only in the traffic stats. */
  SERVICE_SELECT = 'SERVICE_SELECT',
  /** The guest picked a time, once per page load. Counted only in the traffic stats. */
  SLOT_SELECT = 'SLOT_SELECT',
}
