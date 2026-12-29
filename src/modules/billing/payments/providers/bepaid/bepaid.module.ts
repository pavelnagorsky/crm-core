import { Module } from '@nestjs/common';
import { BEPAID_PROVIDER } from './constants/bepaid-provider.token.js';
import { BepaidConfig } from './services/bepaid-config.service.js';
import { BepaidPaymentProvider } from './services/bepaid-payment.provider.js';

@Module({
  providers: [
    BepaidConfig,
    {
      provide: BEPAID_PROVIDER,
      useFactory: ({ values }: BepaidConfig) =>
        values && new BepaidPaymentProvider(values),
      inject: [BepaidConfig],
    },
  ],
  exports: [BEPAID_PROVIDER],
})
export class BepaidModule {}
