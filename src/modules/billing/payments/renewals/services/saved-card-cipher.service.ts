import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ISavedCardsConfig } from '../../../../../config/interfaces/saved-cards-config.interface.js';
import { SecretCipher } from '../../../../../shared/crypto/secret-cipher.js';
import { readSecretKey } from '../../../../../shared/crypto/secret-key.js';
import { OnlineProviders } from '../../online/services/online-providers.service.js';

/** Names of the cards at the providers, at rest. A token opens only in the row it was written for. */
@Injectable()
export class SavedCardCipher {
  private readonly cipher: SecretCipher | null;

  /** Throws without a valid key as soon as a provider that keeps cards is set, so the app does not start. */
  constructor(config: ConfigService, providers: OnlineProviders) {
    this.cipher = providers.keepCards()
      ? new SecretCipher(
          readSecretKey(
            'SAVED_CARDS_KEY',
            config.get<ISavedCardsConfig>('savedCards')?.key,
          ),
        )
      : null;
  }

  encrypt(token: string, cardId: string): string {
    return this.opened().encrypt(token, cardId);
  }

  decrypt(stored: string, cardId: string): string {
    return this.opened().decrypt(stored, cardId);
  }

  private opened(): SecretCipher {
    if (!this.cipher) throw new Error('no provider that keeps cards is set');
    return this.cipher;
  }
}
