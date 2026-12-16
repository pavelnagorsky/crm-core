import { BookingWidgetPlacement } from '../enums/booking-widget-placement.enum.js';
import { BookingWidgetTrigger } from '../enums/booking-widget-trigger.enum.js';
import { normalizeBookingWidgetTrigger } from './booking-widget-trigger.js';

describe('normalizeBookingWidgetTrigger', () => {
  it.each([
    [BookingWidgetPlacement.INLINE, BookingWidgetTrigger.NONE, BookingWidgetTrigger.INLINE_BUTTON],
    [BookingWidgetPlacement.INLINE, BookingWidgetTrigger.FLOATING_BUTTON, BookingWidgetTrigger.INLINE_BUTTON],
    [BookingWidgetPlacement.DIALOG, BookingWidgetTrigger.NONE, BookingWidgetTrigger.NONE],
    [BookingWidgetPlacement.SIDEBAR, BookingWidgetTrigger.NONE, BookingWidgetTrigger.NONE],
    [BookingWidgetPlacement.DIALOG, BookingWidgetTrigger.FLOATING_BUTTON, BookingWidgetTrigger.FLOATING_BUTTON],
  ])('%s with %s is %s', (placement, trigger, expected) => {
    expect(normalizeBookingWidgetTrigger(placement, trigger)).toBe(expected);
  });
});
