import { StaffNotificationKind } from '@prisma/client';
import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationTransferData } from '../interfaces/staff-notification-transfer-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { cardText } from './staff-text.format.js';

/** Goods from another branch came, or their transfer was cancelled. */
export function transferText(
  { kind, sourceLocationName, productCount }: StaffNotificationTransferData,
  { place }: StaffNotificationTextContext,
): TelegramCardText {
  const received = kind === StaffNotificationKind.TRANSFER_RECEIVED;
  return cardText({
    tone: received ? 'good' : 'bad',
    title: received ? 'Пришло перемещение' : 'Перемещение отменено',
    subject: `Из «${sourceLocationName}»`,
    lines: [
      `${productCount} ${russianPlural(productCount, 'товар', 'товара', 'товаров')}`,
    ],
    place,
  });
}
