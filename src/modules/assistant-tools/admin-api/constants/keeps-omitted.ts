/**
 * PUT routes where a field left out of the body keeps its value: all of them, or the named ones. Everything else is
 * filled from the record before a save (`keepUnsent`). Checked in the services; every template exists in the schema (spec).
 */
export const KEEPS_OMITTED: Readonly<Record<string, 'all' | string[]>> = {
  '/locations/{locationId}': 'all',
  '/locations/{locationId}/staff/{id}': 'all',
  '/locations/{locationId}/services/{id}': 'all',
  '/locations/{locationId}/service-bundles/{id}': 'all',
  '/locations/{locationId}/bookings/{id}': 'all',
  '/brands/{brandId}/products/{productId}': 'all',
  '/brands/{brandId}': ['logoFileId'],
  // A new source clears the detail of the old one only when the detail is not sent.
  '/brands/{brandId}/clients/{id}': [
    'acquisitionSource',
    'acquisitionSourceDetail',
    'referredById',
    'servicesDiscountPercent',
    'productsDiscountPercent',
  ],
};
