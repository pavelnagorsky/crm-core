/** Steps of the way from a page view to a visit. The select steps are counted once the page reports them. */
export enum SourcesFunnelStep {
  PAGE_VIEW = 'PAGE_VIEW',
  SERVICE_SELECT = 'SERVICE_SELECT',
  SLOT_SELECT = 'SLOT_SELECT',
  BOOKED = 'BOOKED',
  CAME = 'CAME',
}
