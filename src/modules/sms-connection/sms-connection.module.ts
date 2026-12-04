import { Module } from '@nestjs/common';
import { SmsConnectionController } from './controllers/sms-connection.controller.js';
import { SmsBalanceCron } from './services/sms-balance.cron.js';
import { SmsConnectionService } from './services/sms-connection.service.js';
import { SmsCredentialsCipher } from './services/sms-credentials-cipher.service.js';
import { SmsConnectionFacade } from './sms-connection.facade.js';

/** Locations' own SMS services: catalog, connection, encrypted secret. Fails startup without SMS_CREDENTIALS_KEY. */
@Module({
  controllers: [SmsConnectionController],
  providers: [
    SmsCredentialsCipher,
    SmsConnectionService,
    SmsConnectionFacade,
    SmsBalanceCron,
  ],
  exports: [SmsConnectionFacade],
})
export class SmsConnectionModule {}
