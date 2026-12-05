import { BookingItem } from '@prisma/client';

/**
 * The abonement columns of a booking item: the stored choice (null is AUTO) and the abonement,
 * counter and visit price it goes by (all three or none).
 */
export type BookingItemAbonement = Pick<
  BookingItem,
  | 'abonementChoice'
  | 'abonementAccountId'
  | 'abonementCounterId'
  | 'abonementVisitPrice'
>;
