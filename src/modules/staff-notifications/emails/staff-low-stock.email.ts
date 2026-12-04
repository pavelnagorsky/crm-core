import { StaffLowStockNotification } from '../../notifications/messages/staff-low-stock.notification.js';
import { STAFF_LOW_STOCK_EMAIL_PRODUCTS } from '../constants/staff-notification-feed.constants.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';

/** «2», «1,5»: stock in the email as people write it. */
const QUANTITY_FORMAT = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 3,
});

/** «Заканчивается товар»: the first products by name and how many more. */
export const staffLowStockEmail: StaffNotificationEmail = (context) => {
  const { data } = context;
  if (!('products' in data) || !data.products.length) return null;
  const { products } = data;
  const listed = products.slice(0, STAFF_LOW_STOCK_EMAIL_PRODUCTS);
  return new StaffLowStockNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    variant: products.length > 1 ? 'MANY' : 'ONE',
    productName: products[0].name,
    products: listed.map((product) => ({
      name: product.name,
      unit: product.unit,
      quantityOnHand: QUANTITY_FORMAT.format(Number(product.quantityOnHand)),
      reorderLevel: QUANTITY_FORMAT.format(Number(product.reorderLevel)),
    })),
    moreCount: products.length - listed.length,
    stockUrl: new URL(
      `/app/locations/${context.locationId}/inventory?stock=low`,
      context.frontendDomain,
    ).toString(),
  });
};
