import { BookingWidgetInitialization } from '@prisma/client';
import { BookingWidgetWithLocations } from './booking-widget-with-locations.interface.js';

export interface BookingWidgetWithInitializationHistory extends BookingWidgetWithLocations {
  initializationHistory: BookingWidgetInitialization[];
}
