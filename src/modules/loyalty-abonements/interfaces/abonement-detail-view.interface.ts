import { PaymentMethod, Prisma } from '@prisma/client';
import { AbonementDetailRow } from './abonement-detail-row.interface.js';
import { AbonementHeldItem } from '../../loyalty/interfaces/abonement-held-item.interface.js';
import { AbonementLocationView } from './abonement-location-view.interface.js';
import { AbonementRowView } from './abonement-row-view.interface.js';

/** The card of an abonement. */
export interface AbonementDetailView extends AbonementRowView<AbonementDetailRow> {
  locations: AbonementLocationView[];
  paymentMethods: PaymentMethod[];
  /** Bookings holding its visits, earliest first. */
  upcoming: AbonementHeldItem[];
  /** Money given back by «Вернуть»; null without a refund. */
  refundAmount: Prisma.Decimal | null;
}
