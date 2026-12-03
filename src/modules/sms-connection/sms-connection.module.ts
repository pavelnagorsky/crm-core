import { Module } from '@nestjs/common';
import { StaffNotificationsModule } from '../staff-notifications/staff-notifications.module.js';
import { SmsConnectionController } from './controllers/sms-connection.controller.js';
import { SmsConnectionService } from './services/sms-connection.service.js';
import { SmsCredentialsCipher } from './services/sms-credentials-cipher.service.js';
import { SmsConnectionFacade } from './sms-connection.facade.js';

/** Locations' own SMS services: catalog, connection, encrypted secret. Fails startup without SMS_CREDENTIALS_KEY. */
@Module({
  imports: [StaffNotificationsModule],
  controllers: [SmsConnectionController],
  providers: [SmsCredentialsCipher, SmsConnectionService, SmsConnectionFacade],
  exports: [SmsConnectionFacade],
})
export class SmsConnectionModule {}
