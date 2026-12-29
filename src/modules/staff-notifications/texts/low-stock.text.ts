import { russianPlural } from '../../../shared/i18n/russian-plural.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationLowStockData } from '../interfaces/staff-notification-low-stock-data.interface.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { quantityText } from '../../../shared/quantity/quantity-text.js';
import { cardText } from './staff-text.format.js';

/** One product with what is left and its minimum; several: the first one and how many more. */
export function lowStockText(
  { products }: StaffNotificationLowStockData,
  { units, place }: StaffNotificationTextContext,
): TelegramCardText {
  const [first] = products;
  if (products.length !== 1) {
    const more = products.length - 1;
    return cardText({
      tone: 'wait',
      title: 'Заканчиваются товары',
      subject: first?.name ?? null,
      lines:
        more > 0
          ? [
              `И ещё ${more} ${russianPlural(more, 'товар', 'товара', 'товаров')}`,
            ]
          : [],
      place,
    });
  }
  const amount = (value: string) =>
    `${quantityText(value)} ${units[first.unit]}`;
  const runOut = Number(first.quantityOnHand) <= 0;
  const minimum =
    Number(first.reorderLevel) > 0 ? amount(first.reorderLevel) : null;
  return cardText({
    tone: runOut ? 'bad' : 'wait',
    title: runOut ? 'Товар закончился' : 'Заканчивается товар',
    subject: first.name,
    lines: [
      runOut
        ? minimum && `Минимум ${minimum}`
        : [
            `Осталось ${amount(first.quantityOnHand)}`,
            minimum && `минимум ${minimum}`,
          ]
            .filter(Boolean)
            .join(' · '),
    ].filter((line): line is string => !!line),
    place,
  });
}
