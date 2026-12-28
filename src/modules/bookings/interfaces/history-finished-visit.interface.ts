import { OrderProductItemDto } from '../../orders/dto/order-product-item.dto.js';
import { PaymentDetailsDto } from '../../payments/dto/payment-details.dto.js';
import { BookingStatus } from '../enums/booking-status.enum.js';

/** How a visit ended: it took place, with the products bought and the payment mark, or the client did not come. */
export interface HistoryFinishedVisit {
  key: string;
  status: BookingStatus.COMPLETED | BookingStatus.NO_SHOW;
  products: OrderProductItemDto[];
  payment: PaymentDetailsDto | null;
}
