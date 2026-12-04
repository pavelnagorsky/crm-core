/** Who an event goes to before access and settings are applied. */
export interface StaffNotificationAudience {
  /** Accounts of the masters: the «Мои записи» subscription. */
  ownUserIds: string[];
  /** The «Все записи филиала» subscription takes it too. */
  toAll: boolean;
  /** Never told about their own action. */
  actorUserId: string | null;
  /**
   * Instead of the subscriptions: everyone whose access lets them act on the event, whatever the
   * scope (`mayReceive`): who can fix the SMS connection, who sees the stock.
   */
  byAccess?: boolean;
}
