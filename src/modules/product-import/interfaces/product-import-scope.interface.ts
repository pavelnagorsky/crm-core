export interface ProductImportScope {
  brandId: string;
  locationId: string;
  /** The user may receive stock at the location. */
  canReceive: boolean;
}
