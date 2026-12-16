import { Prisma } from '@prisma/client';
import { BOOKING_WIDGET_INCLUDE } from '../constants/booking-channel-includes.js';

/** A booking widget with its own location and active members in order. */
export interface BookingWidgetWithLocations
  extends Prisma.BookingWidgetGetPayload<{ include: typeof BOOKING_WIDGET_INCLUDE }> {}
