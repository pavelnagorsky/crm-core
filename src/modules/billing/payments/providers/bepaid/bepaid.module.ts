import { Module } from '@nestjs/common';
import { BEPAID_PROVIDERS } from './constants/bepaid-provider.token.js';
import { BepaidConfig } from './services/bepaid-config.service.js';
import { BepaidPaymentProvider } from './services/bepaid-payment.provider.js';

@Module({
  providers: [
    BepaidConfig,
    {
      provide: BEPAID_PROVIDERS,
      useFactory: ({ shops }: BepaidConfig) =>
        shops.map((shop) => new BepaidPaymentProvider(shop)),
      inject: [BepaidConfig],
    },
  ],
  exports: [BEPAID_PROVIDERS],
})
export class BepaidModule {}
