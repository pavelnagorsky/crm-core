import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { PaymentWithMoney } from './payment-with-money.interface.js';

export interface AdminPaymentsPage extends PaginatedResult<PaymentWithMoney> {
  brandNames: Map<string, string>;
}
