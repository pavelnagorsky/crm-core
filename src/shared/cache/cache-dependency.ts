const dependency = (kind: string, id: string) =>
  `${kind}:${encodeURIComponent(id)}`;

export const CacheDependency = {
  brandLifecycle: (id: string) => dependency('brand.lifecycle', id),
  locationLifecycle: (id: string) => dependency('location.lifecycle', id),
  brandProfile: (id: string) => dependency('brand.profile', id),
  locationSettings: (id: string) => dependency('location.settings', id),
  locationHours: (id: string) => dependency('location.hours', id),
  serviceCatalog: (id: string) => dependency('services.catalog', id),
  staffDirectory: (id: string) => dependency('staff.directory', id),
  staffSchedule: (id: string) => dependency('staff.schedule', id),
  pricing: (id: string) => dependency('pricing.location', id),
  brandProducts: (id: string) => dependency('products.brand', id),
  locationProducts: (id: string) => dependency('products.location', id),
  locationReviews: (id: string) => dependency('reviews.location', id),
  publicBookingPages: () => dependency('booking-pages.public', 'all'),
  billingPlans: () => dependency('billing.plans', 'all'),
  billingSettings: () => dependency('billing.settings', 'all'),
  userAccess: (userId: string) => dependency('access.user', userId),
  brandAccess: (brandId: string) => dependency('access.brand', brandId),
  aiConnection: (id: string) => dependency('ai.connection', id),
  subscription: (brandId: string) =>
    dependency('billing.subscription', brandId),
};
