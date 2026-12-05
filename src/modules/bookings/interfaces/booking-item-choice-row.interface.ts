import { BookingItemAbonement } from './booking-item-abonement.interface.js';
import { BookingItemDiscountChoice } from './booking-item-discount-choice.interface.js';

/** A booking item's service and stored discount and abonement picks, as the booking dialog preview reads them. */
export interface BookingItemChoiceRow
  extends
    BookingItemDiscountChoice,
    Pick<BookingItemAbonement, 'abonementChoice' | 'abonementAccountId'> {
  serviceId: string;
}
