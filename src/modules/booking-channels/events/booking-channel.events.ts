import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of the online booking channels of a location. Subject: the page or the widget. */

export const BookingPageCreated = defineDomainEvent<{ pageId: string }>(
  'booking-page.created',
);

export const BookingPageUpdated = defineDomainEvent<{ pageId: string }>(
  'booking-page.updated',
);

export const BookingPageStatusChanged = defineDomainEvent<{
  pageId: string;
  status: string;
}>('booking-page.status-changed');

export const BookingPageDeleted = defineDomainEvent<{ pageId: string }>(
  'booking-page.deleted',
);

export const BookingWidgetCreated = defineDomainEvent<{ widgetId: string }>(
  'booking-widget.created',
);

export const BookingWidgetUpdated = defineDomainEvent<{ widgetId: string }>(
  'booking-widget.updated',
);

export const BookingWidgetStatusChanged = defineDomainEvent<{
  widgetId: string;
  status: string;
}>('booking-widget.status-changed');

export const BookingWidgetDeleted = defineDomainEvent<{ widgetId: string }>(
  'booking-widget.deleted',
);
