import { BookingStatus } from '@prisma/client';
import { BookingAbonementItem } from './booking-abonement-item.interface.js';

/** A booking (deleted ones too) with its items on abonements, for the abonement visit sync. */
export interface BookingAbonementItems {
  id: string;
  brandId: string;
  locationId: string;
  status: BookingStatus;
  deletedAt: Date | null;
  items: BookingAbonementItem[];
}
