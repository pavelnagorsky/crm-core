import { ClientDiscountSource } from '../enums/client-discount-source.enum.js';

/** Title of the personal client discount layer in the cabinet. */
export const CLIENT_DISCOUNT_TITLE = 'Скидка клиента';

/** Title of the personal client discount on the booking page and in the widget. */
export const CLIENT_DISCOUNT_PUBLIC_TITLE = 'Ваша скидка';

/**
 * Titles of the CLIENT_DISCOUNT layer by its source (docs/loyalty-stage2-api.md, section 5): the
 * personal discount as before, the level one «Уровень «VIP»» in the cabinet and «Скидка уровня
 * «VIP»» for the client.
 */
export function clientDiscountTitles(
  source: ClientDiscountSource | null,
  levelName: string | null,
): { title: string; publicTitle: string } {
  if (source === ClientDiscountSource.LEVEL && levelName)
    return {
      title: `Уровень «${levelName}»`,
      publicTitle: `Скидка уровня «${levelName}»`,
    };
  return { title: CLIENT_DISCOUNT_TITLE, publicTitle: CLIENT_DISCOUNT_PUBLIC_TITLE };
}

/** Title of the ABONEMENT layer in the cabinet: «По абонементу «Массаж спины ×10»». */
export function abonementLayerTitle(name: string): string {
  return `По абонементу «${name}»`;
}

/** Title of the ABONEMENT layer on the booking page and in the widget. */
export const ABONEMENT_PUBLIC_TITLE = 'По абонементу';
