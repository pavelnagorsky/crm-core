import { BookingCreatedItemPayload } from './booking-created-item-payload.interface.js';

export interface BookingCreatedPayload {
  number: number;
  items?: BookingCreatedItemPayload[];
  serviceName?: string;
  staffName?: string;
  startTime: string;
  endTime: string;
  price?: string;
  totalPrice?: string;
  currency: string;
  channel?: string;
  /** Status the booking was created with. */
  status?: string;
  isCustomTime?: boolean;
  /** People of a company booking; absent for one person. */
  partySize?: number;
  bundleTitle?: string;
}
