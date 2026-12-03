/** Who an event goes to before access and settings are applied. */
export interface StaffNotificationAudience {
  /** Accounts of the masters: the «Мои записи» subscription. */
  ownUserIds: string[];
  /** The «Все записи филиала» subscription takes it too. */
  toAll: boolean;
  /** Never told about their own action. */
  actorUserId: string | null;
  /** Instead of the subscriptions: everyone who can change the location's settings, whatever the scope. */
  managers?: boolean;
}
