export interface PageReadinessFacts {
  hasLogo: boolean;
  hasPhone: boolean;
  hasSocial: boolean;
  hasAddress: boolean;
  hasMap: boolean;
  hasCover: boolean;
  hasDescription: boolean;
  /** Guests book people: a rental location does not show its staff. */
  bookablePeople: boolean;
  staffCount: number;
  staffWithPhotoCount: number;
  servicesCount: number;
  servicesWithMediaCount: number;
}
