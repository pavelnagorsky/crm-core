import { vi } from 'vitest';
import { ProviderOperationService } from '../payments/online/services/provider-operation.service.js';
import { OnlinePaymentCheckService } from '../payments/online/services/online-payment-check.service.js';

/** The open payment, if any, is not paid online. */
export function nothingOnline(): OnlinePaymentCheckService {
  return {
    check: vi.fn().mockResolvedValue(null),
    beforeChange: vi.fn().mockResolvedValue(undefined),
    beforeClosing: vi.fn().mockResolvedValue(undefined),
  } as unknown as OnlinePaymentCheckService;
}

/** The payments have no pages at a provider. */
export function noOperations(): ProviderOperationService {
  return {
    assertLeftAlone: vi.fn().mockResolvedValue(undefined),
    dropUnopened: vi.fn().mockResolvedValue(undefined),
  } as unknown as ProviderOperationService;
}
