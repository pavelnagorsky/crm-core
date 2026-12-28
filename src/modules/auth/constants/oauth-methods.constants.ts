import { SignInMethod, SignUpMethod } from '@prisma/client';
import { OAuthProviderEnum } from '../enums/oauth-provider.enum.js';

/** How a social sign-in is stored; the names are the same for the registration and the sign-in. */
export const OAUTH_METHODS: Record<
  OAuthProviderEnum,
  SignInMethod & SignUpMethod
> = {
  [OAuthProviderEnum.Google]: 'GOOGLE',
  [OAuthProviderEnum.VK]: 'VK',
  [OAuthProviderEnum.Yandex]: 'YANDEX',
};
