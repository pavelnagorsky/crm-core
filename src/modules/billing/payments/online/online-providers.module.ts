import { Module } from '@nestjs/common';
import { BEPAID_PROVIDER } from '../providers/bepaid/constants/bepaid-provider.token.js';
import { BepaidModule } from '../providers/bepaid/bepaid.module.js';
import { ONLINE_PROVIDERS } from './constants/online-providers.token.js';
import { OnlinePaymentProvider } from './interfaces/online-payment-provider.interface.js';
import { OnlineProviders } from './services/online-providers.service.js';
import { WebhookAddresses } from './services/webhook-addresses.service.js';

/** The one place that lists the providers. A new one: its folder, its module here, its line in the factory. */
@Module({
  imports: [BepaidModule],
  providers: [
    {
      provide: ONLINE_PROVIDERS,
      useFactory: (...providers: (OnlinePaymentProvider | null)[]) =>
        providers.filter((provider) => provider !== null),
      inject: [BEPAID_PROVIDER],
    },
    OnlineProviders,
    WebhookAddresses,
  ],
  exports: [OnlineProviders, WebhookAddresses],
})
export class OnlineProvidersModule {}
