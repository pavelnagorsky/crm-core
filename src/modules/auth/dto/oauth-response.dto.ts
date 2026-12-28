import { SignUpMethod } from '@prisma/client';
import { OAuthProviderEnum } from '../enums/oauth-provider.enum.js';

export class OAuthResponseDto {
  providerId: string;
  providerType: OAuthProviderEnum;
  email: string;
  /** Set when the provider shares the name: saved only to a new account. */
  firstName?: string;
  lastName?: string;
  /** Set when it tells more than the provider: Google One Tap. */
  signUpMethod?: SignUpMethod;

  constructor(partial: Partial<OAuthResponseDto>) {
    Object.assign(this, partial);
  }
}
