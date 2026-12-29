import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ONLINE_PROVIDERS } from '../constants/online-providers.token.js';
import type { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';

type Provider = Pick<OnlinePaymentProvider, 'code'>;

/** Our addresses the providers call. Without a public one paid money would be found only by the job: no start then. */
@Injectable()
export class WebhookAddresses {
  private readonly base: string;

  constructor(
    config: ConfigService,
    @Inject(ONLINE_PROVIDERS) providers: OnlinePaymentProvider[],
  ) {
    const url = config.get<string>('api.publicUrl') ?? '';
    if (providers.length && !URL.canParse(url))
      throw new Error(
        'API_PUBLIC_URL must be set to the public address of the API: online payments are on',
      );
    this.base = url.replace(/\/+$/, '');
  }

  notify({ code }: Provider): string {
    return `${this.base}/public/billing/webhooks/${code}`;
  }

  preAuthorize(provider: Provider): string {
    return `${this.notify(provider)}/verify`;
  }
}
