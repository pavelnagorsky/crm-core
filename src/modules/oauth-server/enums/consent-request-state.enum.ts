/** What the consent screen shows. */
export enum ConsentRequestState {
  /** The choice of brand, locations and level. */
  OK = 'ok',
  /** The person may connect nothing: «С этим аккаунтом нельзя подключить ИИ-агента». */
  FORBIDDEN = 'forbidden',
  /** Expired, finished, unknown or opened by another account: «Подключение не завершено». */
  EXPIRED = 'expired',
}
