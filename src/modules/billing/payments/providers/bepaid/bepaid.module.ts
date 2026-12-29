import { Module } from '@nestjs/common';
import { BepaidConfig } from './services/bepaid-config.service.js';
import { BepaidPaymentProvider } from './services/bepaid-payment.provider.js';

/** Token of the provider of this folder: null while the keys are not set. */
export const BEPAID_PROVIDER = Symbol('BEPAID_PROVIDER');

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
