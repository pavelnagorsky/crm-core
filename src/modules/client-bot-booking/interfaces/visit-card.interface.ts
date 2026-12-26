import { BookingCardFacts } from '../../client-notifications/telegram/interfaces/booking-card-facts.interface.js';

/** «Проверьте запись». */
export interface VisitCard extends Omit<
  BookingCardFacts,
  'price' | 'byAbonement' | 'phone'
> {
  draftId: string;
  /** To pay, decimal strings. */
  total: string;
  /** Before promotions; null: the same. */
  listTotal: string | null;
  currency: string;
  /** The code that lowered the price. */
  promoCode: string | null;
  /** The code that did not suit this visit. */
  refusedPromoCode: string | null;
  withCertificate: boolean;
  /** The abonement that pays and the visits left after this one. */
  abonement: { name: string; left: number } | null;
  /** «Без абонемента»: a bundle has no such choice. */
  canSkipAbonement: boolean;
  name: string;
  phone: string;
  forWhom: string | null;
  /** The person may correct the name. */
  isNew: boolean;
  /** The price of the last card, when the person has to agree again. */
  oldTotal: string | null;
}
