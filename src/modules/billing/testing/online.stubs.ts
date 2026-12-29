import { vi } from 'vitest';
import { RenewalConsentService } from '../payments/renewals/services/renewal-consent.service.js';
import { PaymentLinkService } from '../payments/services/payment-link.service.js';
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

/** No links have been made. */
export function noLinks(): PaymentLinkService {
  return {
    revokeAll: vi.fn().mockResolvedValue(undefined),
  } as unknown as PaymentLinkService;
}

/** Nobody has agreed to be charged by itself. */
export function noRenewals(): RenewalConsentService {
  return {
    findAwaited: vi.fn().mockResolvedValue(null),
    findWorking: vi.fn().mockResolvedValue(null),
    findExpected: vi.fn().mockResolvedValue(new Set()),
    request: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
  } as unknown as RenewalConsentService;
}

/** The payments have no pages at a provider. */
export function noOperations(): ProviderOperationService {
  return {
    assertLeftAlone: vi.fn().mockResolvedValue(undefined),
    assertAllLeftAlone: vi.fn().mockResolvedValue(undefined),
    dropUnopened: vi.fn().mockResolvedValue(undefined),
  } as unknown as ProviderOperationService;
}
