/**
 * Changes the AI of a Klendo admin may offer (`api_call`), each looked through by a person. Only for the spec next to
 * `constants/blocked-operations.ts`: a new route fails it until it is put here or closed there. Put here what an admin may do
 * by a mistaken press: no sign-in, access, secrets or subscription payments, and nothing in the name of a guest.
 */
export const OPEN_OPERATIONS: ReadonlySet<string> = new Set([
  'POST /admin/billing/plans',
  'PATCH /admin/billing/plans/{id}',
  'POST /admin/billing/plans/{id}/archive',
  'POST /admin/billing/plans/{id}/prices',
  'DELETE /admin/billing/plans/{id}/prices/{priceId}',
  'POST /admin/billing/plans/{id}/restore',
  'POST /admin/billing/payment-links/preview',
  'POST /admin/billing/payments/{id}/preview',
  'POST /admin/billing/payments/{id}/refunds/preview',
  'POST /admin/billing/subscriptions/extend-trials',
  'PUT /admin/billing/subscriptions/{brandId}/ai/{feature}',
  'PUT /admin/billing/subscriptions/{brandId}/country',
  'POST /admin/billing/subscriptions/{brandId}/payments/preview',
  'PUT /admin/billing/subscriptions/{brandId}/plan',
  'POST /admin/billing/subscriptions/{brandId}/prolong',
  'POST /admin/billing/subscriptions/{brandId}/resume',
  'POST /admin/billing/subscriptions/{brandId}/start',
  'POST /admin/billing/subscriptions/{brandId}/suspend',

  'DELETE /admin/platform/attention/snooze',
  'PUT /admin/platform/attention/snooze',

  'DELETE /admin/platform/businesses/{brandId}/not-renewing',
  'PUT /admin/platform/businesses/{brandId}/not-renewing',

  'DELETE /admin/platform/notes/{id}',
  'PATCH /admin/platform/notes/{id}',
  'POST /admin/platform/notes',
  'POST /admin/platform/notes/{id}/done',

  'DELETE /admin/platform/requests/{id}',
  'PATCH /admin/platform/requests/{id}',

  'POST /admin/notifications/emails/cancel',
  'POST /admin/notifications/emails/retry',
  'POST /admin/notifications/emails/test',
  'POST /admin/notifications/emails/{id}/cancel',
  'POST /admin/notifications/emails/{id}/retry',

  'POST /brands',
  'PUT /brands/{brandId}',

  'PUT /brands/{brandId}/abonement-settings',

  'POST /brands/{brandId}/abonement-templates',
  'DELETE /brands/{brandId}/abonement-templates/{templateId}',
  'PUT /brands/{brandId}/abonement-templates/{templateId}',
  'POST /brands/{brandId}/abonement-templates/{templateId}/impact',

  'PATCH /brands/{brandId}/abonements/{id}/client',
  'POST /brands/{brandId}/abonements/{id}/extend',
  'POST /brands/{brandId}/abonements/{id}/freezes',
  'POST /brands/{brandId}/abonements/{id}/freezes/{freezeId}/end',
  'POST /brands/{brandId}/abonements/{id}/refund',
  'POST /brands/{brandId}/abonements/{id}/write-off',

  'DELETE /brands/{brandId}/access/invitations/{invitationId}',

  'POST /brands/{brandId}/certificate-templates',
  'DELETE /brands/{brandId}/certificate-templates/{templateId}',
  'PUT /brands/{brandId}/certificate-templates/{templateId}',

  'PATCH /brands/{brandId}/certificates/{id}/client',
  'POST /brands/{brandId}/certificates/{id}/extend',
  'POST /brands/{brandId}/certificates/{id}/void',

  'POST /brands/{brandId}/clients',
  'POST /brands/{brandId}/clients/analytics',
  'POST /brands/{brandId}/clients/import',
  'PUT /brands/{brandId}/clients/{id}',
  'PATCH /brands/{brandId}/clients/{id}/ban',
  'PATCH /brands/{brandId}/clients/{id}/mailings-opt-out',

  'POST /brands/{brandId}/files',
  'DELETE /brands/{brandId}/files/{fileId}',

  'POST /brands/{brandId}/locations',

  'POST /brands/{brandId}/loyalty/bonus-adjustments',
  'PUT /brands/{brandId}/loyalty/bonus-program',
  'POST /brands/{brandId}/loyalty/expiry-reminders',

  'POST /brands/{brandId}/mailings/campaigns',
  'POST /brands/{brandId}/mailings/campaigns/preview',
  'PUT /brands/{brandId}/mailings/campaigns/{id}',
  'POST /brands/{brandId}/mailings/campaigns/{id}/cancel',
  'PUT /brands/{brandId}/mailings/scenarios/{type}',
  'PUT /brands/{brandId}/mailings/service-intervals',
  'PUT /brands/{brandId}/mailings/settings',
  'POST /brands/{brandId}/mailings/test',

  'POST /brands/{brandId}/product-categories',
  'DELETE /brands/{brandId}/product-categories/{categoryId}',
  'PUT /brands/{brandId}/product-categories/{categoryId}',

  'POST /brands/{brandId}/products',
  'DELETE /brands/{brandId}/products/{productId}',
  'PUT /brands/{brandId}/products/{productId}',
  'POST /brands/{brandId}/products/{productId}/packagings',
  'PATCH /brands/{brandId}/products/{productId}/packagings/{packagingId}/status',
  'PATCH /brands/{brandId}/products/{productId}/status',

  'POST /brands/{brandId}/subscription/custom-plan-request',
  'POST /brands/{brandId}/subscription/plan-change',

  'POST /brands/{brandId}/suppliers',
  'DELETE /brands/{brandId}/suppliers/{supplierId}',
  'PUT /brands/{brandId}/suppliers/{supplierId}',

  'DELETE /locations/{locationId}',
  'PUT /locations/{locationId}',

  'POST /locations/{locationId}/booking-pages',
  'DELETE /locations/{locationId}/booking-pages/{pageId}',
  'PUT /locations/{locationId}/booking-pages/{pageId}',
  'PATCH /locations/{locationId}/booking-pages/{pageId}/status',

  'POST /locations/{locationId}/booking-widgets',
  'DELETE /locations/{locationId}/booking-widgets/{widgetId}',
  'PUT /locations/{locationId}/booking-widgets/{widgetId}',
  'PATCH /locations/{locationId}/booking-widgets/{widgetId}/status',

  'POST /locations/{locationId}/bookings/cancel',
  'POST /locations/{locationId}/bookings/complete',
  'POST /locations/{locationId}/bookings/confirm',
  'POST /locations/{locationId}/bookings/manual',
  'POST /locations/{locationId}/bookings/pay',
  'DELETE /locations/{locationId}/bookings/{id}',
  'PUT /locations/{locationId}/bookings/{id}',
  'POST /locations/{locationId}/bookings/{id}/cancel',
  'POST /locations/{locationId}/bookings/{id}/items',
  'POST /locations/{locationId}/bookings/{id}/move-to-session',
  'PUT /locations/{locationId}/bookings/{id}/payment',
  'POST /locations/{locationId}/bookings/{id}/payment/undo',
  'PUT /locations/{locationId}/bookings/{id}/seats',
  'PATCH /locations/{locationId}/bookings/{id}/status',

  'POST /locations/{locationId}/calendar',
  'DELETE /locations/{locationId}/calendar/{eventId}',
  'PUT /locations/{locationId}/calendar/{eventId}',
  'PUT /locations/{locationId}/calendar/{eventId}/occurrence',

  'POST /locations/{locationId}/certificates/{id}/send',

  'PUT /locations/{locationId}/client-notifications',

  'POST /locations/{locationId}/group-sessions',
  'PUT /locations/{locationId}/group-sessions/{sessionId}',
  'POST /locations/{locationId}/group-sessions/{sessionId}/cancel',
  'POST /locations/{locationId}/group-sessions/{sessionId}/participants/series',
  'POST /locations/{locationId}/group-sessions/{sessionId}/participants/{bookingId}/leave-series',
  'DELETE /locations/{locationId}/group-sessions/{sessionId}/waitlist/{entryId}',
  'POST /locations/{locationId}/group-sessions/{sessionId}/waitlist/{entryId}/enroll',

  'PUT /locations/{locationId}/hours',
  'POST /locations/{locationId}/hours/conflicts',
  'POST /locations/{locationId}/hours/overrides',
  'DELETE /locations/{locationId}/hours/overrides/{overrideId}',
  'PATCH /locations/{locationId}/hours/overrides/{overrideId}',

  'POST /locations/{locationId}/inventory/documents',
  'PUT /locations/{locationId}/inventory/documents/{documentId}',
  'PATCH /locations/{locationId}/inventory/documents/{documentId}/status',

  'POST /locations/{locationId}/orders',
  'POST /locations/{locationId}/orders/pricing',
  'DELETE /locations/{locationId}/orders/{orderId}',
  'PUT /locations/{locationId}/orders/{orderId}',
  'POST /locations/{locationId}/orders/{orderId}/items',
  'POST /locations/{locationId}/orders/{orderId}/items/confirm',
  'PUT /locations/{locationId}/orders/{orderId}/payment',
  'POST /locations/{locationId}/orders/{orderId}/payment-operations/{operationId}/void',
  'POST /locations/{locationId}/orders/{orderId}/refunds',
  'POST /locations/{locationId}/orders/{orderId}/returns',
  'POST /locations/{locationId}/orders/{orderId}/returns/preview',
  'PATCH /locations/{locationId}/orders/{orderId}/status',

  'POST /locations/{locationId}/payroll/correction-preview',
  'POST /locations/{locationId}/payroll/periods',
  'DELETE /locations/{locationId}/payroll/periods/{id}',
  'POST /locations/{locationId}/payroll/periods/{id}/approve',
  'POST /locations/{locationId}/payroll/periods/{id}/calculate',
  'POST /locations/{locationId}/payroll/periods/{id}/pay',
  'POST /locations/{locationId}/payroll/results/{id}/corrections',

  'POST /locations/{locationId}/price-levels',
  'DELETE /locations/{locationId}/price-levels/{levelId}',
  'PATCH /locations/{locationId}/price-levels/{levelId}',
  'POST /locations/{locationId}/price-levels/{levelId}/bulk-fill',
  'POST /locations/{locationId}/price-levels/{levelId}/bulk-fill/preview',

  'POST /locations/{locationId}/price-rules',
  'POST /locations/{locationId}/price-rules/preview',
  'POST /locations/{locationId}/price-rules/promo-code',
  'PUT /locations/{locationId}/price-rules/{ruleId}',
  'POST /locations/{locationId}/price-rules/{ruleId}/archive',
  'POST /locations/{locationId}/price-rules/{ruleId}/duplicate',
  'PATCH /locations/{locationId}/price-rules/{ruleId}/enabled',
  'POST /locations/{locationId}/price-rules/{ruleId}/restore',

  'POST /locations/{locationId}/pricing/explain',
  'POST /locations/{locationId}/pricing/rounding-preview',
  'PUT /locations/{locationId}/pricing/settings',

  'POST /locations/{locationId}/product-import',
  'POST /locations/{locationId}/product-import/errors',
  'POST /locations/{locationId}/product-import/preview',

  'POST /locations/{locationId}/product-price-changes',
  'POST /locations/{locationId}/product-price-changes/preview',
  'POST /locations/{locationId}/product-price-changes/{changeId}/cancel',
  'POST /locations/{locationId}/product-price-changes/{changeId}/rollback',

  'POST /locations/{locationId}/product-prices/import',
  'POST /locations/{locationId}/product-prices/import/preview',

  'PUT /locations/{locationId}/products/{productId}',

  'POST /locations/{locationId}/reviews/import',
  'DELETE /locations/{locationId}/reviews/{reviewId}',
  'DELETE /locations/{locationId}/reviews/{reviewId}/reply',
  'PUT /locations/{locationId}/reviews/{reviewId}/reply',
  'PATCH /locations/{locationId}/reviews/{reviewId}/visibility',

  'POST /locations/{locationId}/service-bundles',
  'DELETE /locations/{locationId}/service-bundles/{id}',
  'PUT /locations/{locationId}/service-bundles/{id}',
  'PATCH /locations/{locationId}/service-bundles/{id}/status',

  'POST /locations/{locationId}/service-categories',
  'DELETE /locations/{locationId}/service-categories/{categoryId}',
  'PUT /locations/{locationId}/service-categories/{categoryId}',

  'POST /locations/{locationId}/service-price-changes',
  'POST /locations/{locationId}/service-price-changes/preview',
  'POST /locations/{locationId}/service-price-changes/{changeId}/cancel',
  'POST /locations/{locationId}/service-price-changes/{changeId}/rollback',

  'POST /locations/{locationId}/service-prices/import',
  'POST /locations/{locationId}/service-prices/import/preview',

  'POST /locations/{locationId}/services',
  'DELETE /locations/{locationId}/services/{id}',
  'PUT /locations/{locationId}/services/{id}',
  'PATCH /locations/{locationId}/services/{id}/status',
  'PUT /locations/{locationId}/services/{serviceId}/level-prices',
  'PUT /locations/{locationId}/services/{serviceId}/staff-prices',

  'DELETE /locations/{locationId}/setup/dismissals/{recommendation}',
  'POST /locations/{locationId}/setup/dismissals/{recommendation}',

  'POST /locations/{locationId}/staff',

  'PUT /locations/{locationId}/staff-notification-settings',

  'POST /locations/{locationId}/staff-notifications/read-all',
  'POST /locations/{locationId}/staff-notifications/{id}/read',

  'PUT /locations/{locationId}/staff-shifts',

  'DELETE /locations/{locationId}/staff/{id}',
  'PUT /locations/{locationId}/staff/{id}',
  'PUT /locations/{locationId}/staff/{id}/compensation',
  'POST /locations/{locationId}/staff/{id}/earnings',
  'PUT /locations/{locationId}/staff/{id}/shifts',
  'PATCH /locations/{locationId}/staff/{id}/status',
  'PUT /locations/{locationId}/staff/{staffId}/service-prices',
  'PUT /locations/{locationId}/staff/{staffId}/service-setup',
]);
