import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { INotificationsConfig } from '../../config/interfaces/notifications-config.interface.js';
import { createSmsProvider } from './create-sms-provider.js';
import { ISmsConfig } from './interfaces/sms-config.interface.js';
import { SMS_PROVIDER } from './sms-provider.token.js';

@Module({
  providers: [
    {
      provide: SMS_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        createSmsProvider(
          config.getOrThrow<INotificationsConfig>('notificationsConfig'),
          config.getOrThrow<ISmsConfig>('sms'),
        ),
    },
  ],
  exports: [SMS_PROVIDER],
})
export class SmsModule {}
