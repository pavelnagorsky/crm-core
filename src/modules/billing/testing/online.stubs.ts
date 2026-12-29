import { vi } from 'vitest';
import { OnlinePaymentCheckService } from '../payments/online/services/online-payment-check.service.js';

/** The open payment, if any, is not paid online. */
export function nothingOnline(): OnlinePaymentCheckService {
  return {
    check: vi.fn().mockResolvedValue(null),
    beforeChange: vi.fn().mockResolvedValue(undefined),
    beforeClosing: vi.fn().mockResolvedValue(undefined),
  } as unknown as OnlinePaymentCheckService;
}
