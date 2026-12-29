import { StaffLowStockNotification } from '../../notifications/messages/staff-low-stock.notification.js';
import { STAFF_LOW_STOCK_EMAIL_PRODUCTS } from '../constants/staff-notification-feed.constants.js';
import { quantityText } from '../../../shared/quantity/quantity-text.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';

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
      quantityOnHand: quantityText(product.quantityOnHand),
      reorderLevel: quantityText(product.reorderLevel),
    })),
    moreCount: products.length - listed.length,
    stockUrl: new URL(
      `/app/locations/${context.locationId}/inventory?stock=low`,
      context.frontendDomain,
    ).toString(),
  });
};
