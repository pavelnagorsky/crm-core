import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ISmsConnectionsConfig } from '../../../config/interfaces/sms-connections-config.interface.js';
import { SecretCipher } from '../../../shared/crypto/secret-cipher.js';
import { readSecretKey } from '../../../shared/crypto/secret-key.js';

/** Secrets of SMS connections at rest, with SMS_CREDENTIALS_KEY. */
@Injectable()
export class SmsCredentialsCipher extends SecretCipher {
  /** Throws without a valid key, so the app does not start. */
  constructor(config: ConfigService) {
    super(
      readSecretKey(
        'SMS_CREDENTIALS_KEY',
        config.get<ISmsConnectionsConfig>('smsConnections')?.credentialsKey,
      ),
    );
  }
}
