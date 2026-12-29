import { Read } from '../../access/utils/permission.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { CabinetPage } from '../enums/cabinet-page.enum.js';
import { CabinetPageRow } from '../interfaces/cabinet-page-row.interface.js';

/** Paths of crm-frontend `src/shared/router/paths.ts` with the permissions of `route-access.ts`. */
export const CABINET_PAGES: Readonly<Record<CabinetPage, CabinetPageRow>> = {
  [CabinetPage.CALENDAR]: {
    path: 'calendar',
    button: 'Открыть календарь',
    permission: Read(Claim.BOOKING),
  },
  [CabinetPage.BOOKINGS]: {
    path: 'bookings',
    button: 'Открыть записи',
    permission: Read(Claim.BOOKING),
  },
  [CabinetPage.CLIENTS]: {
    path: 'clients',
    ofBrand: true,
    button: 'Открыть клиентов',
    permission: Read(Claim.CLIENT),
  },
  [CabinetPage.SERVICES]: {
    path: 'services',
    button: 'Открыть услуги',
    permission: Read(Claim.SERVICE),
  },
  [CabinetPage.PRICES_AND_PROMOTIONS]: {
    path: 'pricing',
    button: 'Открыть цены и акции',
    permission: Read(Claim.PRICING),
  },
  [CabinetPage.STAFF_AND_SHIFTS]: {
    path: 'staff',
    button: 'Открыть сотрудников',
    permission: Read(Claim.STAFF),
  },
  [CabinetPage.PAYROLL]: {
    path: 'payroll',
    button: 'Открыть зарплату',
    permission: Read(Claim.PAYROLL),
  },
  [CabinetPage.SALES]: {
    path: 'orders',
    button: 'Открыть продажи',
    permission: Read(Claim.ORDER),
  },
  [CabinetPage.STOCK]: {
    path: 'inventory',
    button: 'Открыть склад',
    permission: Read(Claim.INVENTORY),
  },
  [CabinetPage.PRODUCTS]: {
    path: 'products',
    ofBrand: true,
    button: 'Открыть товары',
    permission: Read(Claim.PRODUCT_CATALOG),
  },
  [CabinetPage.REVIEWS]: {
    path: 'reviews',
    button: 'Открыть отзывы',
    permission: Read(Claim.REVIEW),
  },
  [CabinetPage.LOYALTY]: {
    path: 'loyalty',
    ofBrand: true,
    button: 'Открыть лояльность',
    permission: Read(Claim.LOYALTY),
  },
  [CabinetPage.MAILINGS]: {
    path: 'mailings',
    ofBrand: true,
    button: 'Открыть рассылки',
    permission: Read(Claim.MAILING),
  },
  [CabinetPage.ONLINE_BOOKING]: {
    path: 'booking-pages',
    button: 'Открыть страницы записи',
    permission: Read(Claim.BOOKING_CHANNEL),
  },
  [CabinetPage.LOCATION_SETTINGS]: {
    path: 'settings',
    button: 'Открыть настройки филиала',
    permission: Read(Claim.LOCATION),
  },
  [CabinetPage.BUSINESS_SETTINGS]: {
    path: 'settings',
    ofBrand: true,
    button: 'Открыть настройки бренда',
    permission: Read(Claim.BRAND),
  },
  [CabinetPage.SUBSCRIPTION]: {
    path: 'billing',
    ofBrand: true,
    button: 'Открыть подписку',
    permission: Read(Claim.BILLING),
  },
};
