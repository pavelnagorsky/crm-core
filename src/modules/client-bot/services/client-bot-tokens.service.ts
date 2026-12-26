import { Injectable } from '@nestjs/common';
import { ClientBot } from '@prisma/client';
import { SecretCipher } from '../../../shared/crypto/secret-cipher.js';
import { readSecretKey } from '../../../shared/crypto/secret-key.js';
import { ClientBotConfig } from './client-bot-config.service.js';

/** Tokens of the bots at rest: bound to the row, so one cannot be moved to another bot. Never logged. */
@Injectable()
export class ClientBotTokens {
  private readonly cipher: SecretCipher | null;

  constructor({ values }: ClientBotConfig) {
    this.cipher =
      values &&
      new SecretCipher(
        readSecretKey('CLIENT_BOT_TOKENS_KEY', values.tokensKey),
      );
  }

  seal(token: string, botId: string): string {
    return this.required.encrypt(token, botId);
  }

  open(bot: Pick<ClientBot, 'id' | 'tokenCipher'>): string {
    return this.required.decrypt(bot.tokenCipher, bot.id);
  }

  private get required(): SecretCipher {
    if (!this.cipher) throw new Error('client bots are not set up');
    return this.cipher;
  }
}
