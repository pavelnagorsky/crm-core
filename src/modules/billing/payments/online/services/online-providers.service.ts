import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { ONLINE_PROVIDERS } from '../constants/online-providers.token.js';
import type { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';
import { OnlineSale } from '../interfaces/online-sale.interface.js';

/** Finds the provider of a new sale and of money taken before. */
@Injectable()
export class OnlineProviders {
  constructor(
    @Inject(ONLINE_PROVIDERS)
    private readonly providers: OnlinePaymentProvider[],
  ) {}

  /** Null: this cannot be paid online. */
  forSale(sale: OnlineSale): OnlinePaymentProvider | null {
    return (
      this.providers.find(
        (provider) => provider.sells && provider.supports(sale),
      ) ?? null
    );
  }

  forSaleOrThrow(sale: OnlineSale): OnlinePaymentProvider {
    const provider = this.forSale(sale);
    if (!provider)
      throw new AppException(
        ErrorCode.ONLINE_PAYMENT_NOT_AVAILABLE,
        HttpStatus.CONFLICT,
      );
    return provider;
  }

  /** Null: its keys have been taken away while its money is still here. */
  find(code: string, account: string): OnlinePaymentProvider | null {
    return (
      this.providers.find(
        (provider) => provider.code === code && provider.account === account,
      ) ?? null
    );
  }

  /** At least one of them can charge a card again. */
  keepCards(): boolean {
    return this.providers.some(({ savedCards }) => !!savedCards);
  }

  /** Every shop of a provider: they share one address for notifications. */
  ofCode(code: string): OnlinePaymentProvider[] {
    return this.providers.filter((provider) => provider.code === code);
  }
}
