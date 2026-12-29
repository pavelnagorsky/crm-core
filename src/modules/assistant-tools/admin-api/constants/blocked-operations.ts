import { BlockedOperation } from '../interfaces/blocked-operation.interface.js';

const SIGN_IN = 'вход и токены';
const ACCOUNT = 'свой аккаунт';
const ACCESS = 'передача и выдача доступа';
const SECRETS = 'секреты';
const MONEY = 'деньги и удаление';
const SERVICE = 'служебное';
const GUEST = 'действия гостя на странице записи';
const PEOPLE = 'чужие учётные записи';
const LETTERS = 'письма клиентам';

/**
 * Closed to the platform admin's AI agent whatever it is asked: it reads other people's texts (support requests,
 * reviews, brand names), and an injected command could ask for one of these. Checked by template and by the final
 * path; every non-prefix template exists in the schema (spec). A new operation that changes something goes here or to
 * `testing/open-operations.ts`, otherwise the spec fails.
 */
export const BLOCKED_OPERATIONS: readonly BlockedOperation[] = [
  { method: '*', template: '/auth', prefix: true, reason: SIGN_IN },
  { method: '*', template: '/oauth', prefix: true, reason: SIGN_IN },
  { method: '*', template: '/mcp', prefix: true, reason: SIGN_IN },
  { method: '*', template: '/.well-known', prefix: true, reason: SIGN_IN },
  {
    method: '*',
    template: '/admin/ai-connections',
    prefix: true,
    reason: SIGN_IN,
  },
  { method: '*', template: '/admin/ai-usage', prefix: true, reason: SIGN_IN },
  {
    method: '*',
    template: '/brands/{brandId}/ai-connections',
    prefix: true,
    reason: SIGN_IN,
  },
  // Of the bot itself: it signs people in and ties their Telegram.
  { method: '*', template: '/telegram', prefix: true, reason: SERVICE },
  // The dialogue itself: it must not press its own buttons.
  { method: '*', template: '/assistant', prefix: true, reason: SERVICE },
  // A link of `/users/me/telegram/link-token` would tie the admin's bot to a stranger.
  { method: 'POST', template: '/users/me', prefix: true, reason: ACCOUNT },
  { method: 'PUT', template: '/users/me', prefix: true, reason: ACCOUNT },
  { method: 'PATCH', template: '/users/me', prefix: true, reason: ACCOUNT },
  { method: 'DELETE', template: '/users/me', prefix: true, reason: ACCOUNT },
  {
    method: 'POST',
    template: '/admin/brands/{brandId}/owner-replacement',
    reason: ACCESS,
  },
  {
    method: 'POST',
    template: '/brands/{brandId}/access/invitations',
    reason: ACCESS,
  },
  {
    method: 'GET',
    template: '/brands/{brandId}/access/invitations/{invitationId}/link',
    reason: ACCESS,
  },
  {
    method: 'POST',
    template: '/brands/{brandId}/access/invitations/{invitationId}/send-email',
    reason: ACCESS,
  },
  { method: 'POST', template: '/access/invitations/preview', reason: ACCESS },
  { method: 'POST', template: '/access/invitations/accept', reason: ACCESS },
  {
    method: 'PATCH',
    template: '/brands/{brandId}/access/memberships/{membershipId}',
    reason: ACCESS,
  },
  {
    method: 'DELETE',
    template: '/brands/{brandId}/access/memberships/{membershipId}',
    reason: ACCESS,
  },
  {
    method: 'PATCH',
    template: '/locations/{locationId}/access/memberships/{membershipId}',
    reason: ACCESS,
  },
  {
    method: 'DELETE',
    template: '/locations/{locationId}/access/memberships/{membershipId}',
    reason: ACCESS,
  },
  {
    method: 'PATCH',
    template: '/brands/{brandId}/access/policies',
    reason: ACCESS,
  },
  {
    method: 'PATCH',
    template: '/locations/{locationId}/access/policies',
    reason: ACCESS,
  },
  {
    method: 'DELETE',
    template: '/brands/{brandId}/access/policies/{role}/overrides',
    reason: ACCESS,
  },
  {
    method: 'DELETE',
    template: '/locations/{locationId}/access/policies/{role}/overrides',
    reason: ACCESS,
  },
  {
    method: 'PUT',
    template: '/locations/{locationId}/sms-connection',
    reason: SECRETS,
  },
  {
    method: 'DELETE',
    template: '/locations/{locationId}/sms-connection',
    reason: SECRETS,
  },
  {
    method: 'POST',
    template: '/locations/{locationId}/sms-connection/test',
    reason: SECRETS,
  },
  {
    method: 'POST',
    template: '/locations/{locationId}/sms-connection/check',
    reason: SECRETS,
  },
  // What a guest does on the booking page: codes by SMS, bookings in the name of a client.
  { method: 'POST', template: '/public', prefix: true, reason: GUEST },
  { method: 'PUT', template: '/public', prefix: true, reason: GUEST },
  { method: 'PATCH', template: '/public', prefix: true, reason: GUEST },
  { method: 'DELETE', template: '/public', prefix: true, reason: GUEST },
  // The answer holds a token that manages the booking.
  {
    method: 'GET',
    template: '/public/booking-links/{code}',
    reason: SECRETS,
  },
  { method: '*', template: '/private-files', prefix: true, reason: SECRETS },
  {
    method: 'POST',
    template: '/locations/{locationId}/bookings/{id}/client-token',
    reason: SECRETS,
  },
  // Emails to CRM accounts carry password reset codes and invitation links.
  {
    method: 'GET',
    template: '/admin/notifications/emails/{id}',
    reason: SECRETS,
  },
  {
    method: 'GET',
    template: '/admin/notifications/emails/{id}/preview',
    reason: SECRETS,
  },
  {
    method: 'PUT',
    template: '/brands/{brandId}/subscription/auto-renewal/{purpose}',
    reason: MONEY,
  },
  {
    method: 'DELETE',
    template: '/brands/{brandId}/subscription/auto-renewal/{purpose}',
    reason: MONEY,
  },
  {
    method: 'DELETE',
    template: '/brands/{brandId}/subscription/card',
    reason: MONEY,
  },
  {
    method: 'POST',
    template:
      '/admin/billing/subscriptions/{brandId}/auto-renewal/{purpose}/disable',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/brands/{brandId}/subscription/payments',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/brands/{brandId}/subscription/payments/{id}/check',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/brands/{brandId}/subscription/payments/{id}/cancel',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/subscriptions/{brandId}/payments',
    reason: MONEY,
  },
  {
    method: 'GET',
    template: '/admin/billing/payment-links',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/payment-links',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/payment-links/{id}/revoke',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/public/payment-links/view',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/public/payment-links/pay',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/public/payment-links/check',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/public/payment-links/document',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/payments/{id}/confirm',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/payments/{id}/cancel',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/payments/{id}/details-sent',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/payments/{id}/refunds',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/payments/{id}/refunds/outside',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/money/{id}/refund',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/money/{id}/apply',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/money/{id}/record',
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/money/{id}/close',
    reason: MONEY,
  },
  {
    method: 'GET',
    template: '/admin/billing/payments/export',
    reason: MONEY,
  },
  {
    method: 'GET',
    template: '/admin/billing/payments/{id}/documents',
    prefix: true,
    reason: MONEY,
  },
  {
    method: 'GET',
    template: '/brands/{brandId}/subscription/payments/{id}/documents',
    prefix: true,
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/billing/subscriptions/{brandId}/custom-plan/close',
    reason: MONEY,
  },
  // Filling a business with a past writes hundreds of visits at once; only the scripts do it.
  {
    method: '*',
    template: '/admin/brands/{brandId}/history',
    prefix: true,
    reason: SERVICE,
  },
  // The payment details owners pay to and the admin's payment email.
  { method: 'PUT', template: '/admin/billing/settings', reason: MONEY },
  // Private talks of clients: only their salon reads them and answers.
  {
    method: '*',
    template: '/locations/{locationId}/client-dialogs',
    prefix: true,
    reason: SERVICE,
  },
  // Bots of salons: their process, their life, and the AI the salon pays for.
  {
    method: '*',
    template: '/client-bot',
    prefix: true,
    reason: SERVICE,
  },
  {
    method: 'POST',
    template: '/brands/{brandId}/client-bot',
    prefix: true,
    reason: MONEY,
  },
  {
    method: 'PUT',
    template: '/brands/{brandId}/client-bot',
    prefix: true,
    reason: MONEY,
  },
  {
    method: 'DELETE',
    template: '/brands/{brandId}/client-bot',
    prefix: true,
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/client-bots',
    prefix: true,
    reason: MONEY,
  },
  {
    method: 'POST',
    template: '/admin/subscriptions/{brandId}/ai',
    prefix: true,
    reason: MONEY,
  },
  {
    method: 'PUT',
    template: '/admin/subscriptions/{brandId}/ai',
    prefix: true,
    reason: MONEY,
  },
  { method: 'PUT', template: '/admin/ai-packs', reason: MONEY },
  { method: 'DELETE', template: '/brands/{brandId}', reason: MONEY },
  // «Тестовый» takes a business out of the money of the platform.
  {
    method: 'PATCH',
    template: '/admin/platform/businesses/{brandId}/profile',
    reason: MONEY,
  },
  // Ending sessions and letters to people.
  {
    method: 'POST',
    template: '/admin/platform/users',
    prefix: true,
    reason: PEOPLE,
  },
  // A letter to a client in the name of Klendo.
  {
    method: 'POST',
    template: '/admin/platform/requests/{id}/replies',
    reason: LETTERS,
  },
  // Words of a client that nobody has said: the texts of requests come from strangers.
  {
    method: 'POST',
    template: '/admin/platform/requests/{id}/client-messages',
    reason: LETTERS,
  },
  // Devices and times of a person's sign-ins.
  {
    method: 'GET',
    template: '/admin/platform/users/{id}/sign-ins',
    reason: SECRETS,
  },
  // Clients of businesses, though with a hidden phone.
  { method: 'GET', template: '/admin/platform/sms', reason: SECRETS },
  { method: '*', template: '/health', prefix: true, reason: SERVICE },
  { method: '*', template: '/metrics', prefix: true, reason: SERVICE },
  { method: '*', template: '/webhooks', prefix: true, reason: SERVICE },
];
