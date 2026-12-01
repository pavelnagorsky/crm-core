export enum PhoneSmsAlert {
  /** The daily platform limit is close or reached. */
  LIMIT = 'limit',
  /** The provider rejected an SMS. */
  PROVIDER = 'provider',
  /** Few messages are left on the provider's account. */
  CREDITS = 'credits',
}
