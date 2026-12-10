import { RevenueSaleType } from '../enums/revenue-sale-type.enum.js';

/** Names of the revenue kinds, as the «Выручка по видам» card shows them. */
export const REVENUE_KIND_LABELS: Record<RevenueSaleType, string> = {
  [RevenueSaleType.SERVICE]: 'Услуги',
  [RevenueSaleType.PRODUCT]: 'Товары',
  [RevenueSaleType.CERTIFICATE]: 'Сертификаты',
  [RevenueSaleType.ABONEMENT]: 'Абонементы',
};

/** Weekdays from Monday, as the occupancy heatmap shows them. */
export const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
