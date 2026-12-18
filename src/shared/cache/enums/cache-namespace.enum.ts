export enum CacheNamespace {
  BRAND_PROFILE = 'brand.profile',
  LOCATION_SETTINGS = 'location.settings',
  LOCATION_HOURS = 'location.hours',
  // Hourly grid, performer kind and guests since 2026-12-18: new names, so no replica reads an older shape.
  SERVICE_CATALOG = 'services.catalog-hourly',
  STAFF_BOOKING_DIRECTORY = 'staff.booking-directory',
  // Shifts in minutes since 2026-12-18: a new name, so no replica reads a snapshot of TIME shifts.
  STAFF_SCHEDULE = 'staff.schedule-minutes',
  PRICING_SNAPSHOT = 'pricing.snapshot-hourly',
  PROMOTION_USAGE = 'pricing.promotion-usage',
  BRAND_PRODUCT_CATALOG = 'products.brand-catalog',
  LOCATION_PRODUCT_OFFERS = 'products.location-offers',
  PUBLIC_BOOKING_PAGE_LIST = 'booking-pages.public-list',
  REVIEW_LOCATION_OVERVIEW = 'reviews.location-overview',
  REVIEW_STAFF_SUMMARIES = 'reviews.staff-summaries',
  BILLING_PLANS = 'billing.plans',
  BILLING_SETTINGS = 'billing.settings',
  SUBSCRIPTION_STATE = 'billing.subscription-state',
  USER_ACCESS = 'access.user',
}
