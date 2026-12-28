import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNotificationLink } from '../interfaces/staff-notification-link.type.js';

/** The cabinet page of a notification, as the bell of crm-frontend opens it (`link-href.ts`). */
export function staffNotificationPath(
  link: StaffNotificationLink,
  brandId: string,
): string {
  const brand = `/app/brands/${brandId}`;
  switch (link.type) {
    case StaffNotificationLinkType.BOOKING:
      return `${location(link.locationId)}/bookings/${link.bookingId}`;
    case StaffNotificationLinkType.REVIEWS:
      return `${location(link.locationId)}/reviews`;
    case StaffNotificationLinkType.INVENTORY_LOW_STOCK:
      return `${location(link.locationId)}/inventory?stock=low`;
    case StaffNotificationLinkType.INVENTORY_DOCUMENT:
      return `${location(link.locationId)}/inventory/documents/${link.documentId}`;
    case StaffNotificationLinkType.SMS_CONNECTION:
      return `${location(link.locationId)}/notifications`;
    case StaffNotificationLinkType.CALENDAR_DAY:
      return `${location(link.locationId)}/calendar?date=${link.day}`;
    case StaffNotificationLinkType.STAFF_SCHEDULE:
      return link.staffId
        ? `${location(link.locationId)}/staff/${link.staffId}?tab=shifts`
        : `${location(link.locationId)}/staff`;
    case StaffNotificationLinkType.TEAM_MEMBER:
      return `${link.locationId ? location(link.locationId) : brand}/access`;
    case StaffNotificationLinkType.BILLING:
      return `${brand}/billing`;
    case StaffNotificationLinkType.CLIENT_DIALOG:
      return `${location(link.locationId)}/client-dialogs?chat=${link.chatId}`;
    case StaffNotificationLinkType.CLIENT_BOT:
      return `${brand}/client-bot`;
    case StaffNotificationLinkType.CERTIFICATES_EXPIRING:
      return `${brand}/loyalty?status=EXPIRING`;
    case StaffNotificationLinkType.ABONEMENTS_EXPIRING:
      return `${brand}/loyalty?tab=abonements&status=EXPIRING`;
  }
}

/** The page on the cabinet domain; `notificationId` marks its row read when the page opens. */
export function staffNotificationUrl(
  path: string,
  notificationId: string | null,
  frontendDomain: string,
): string {
  const url = new URL(path, frontendDomain);
  if (notificationId) url.searchParams.set('notification', notificationId);
  return url.toString();
}

function location(id: string): string {
  return `/app/locations/${id}`;
}
