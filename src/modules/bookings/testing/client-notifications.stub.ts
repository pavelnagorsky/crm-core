import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';

/** Client notifications that queue nothing and have no pending notice. */
export function clientNotificationsStub() {
  return {
    smsSummary: vi.fn().mockResolvedValue(new Map()),
    pendingNotice: vi.fn().mockResolvedValue(null),
    pendingNotices: vi.fn().mockResolvedValue(new Map()),
    expectedNoticeOnCreate: vi.fn().mockResolvedValue(null),
    expectedNoticeAfterEdit: vi.fn().mockResolvedValue(null),
  } satisfies Partial<Record<keyof ClientNotificationsFacade, unknown>>;
}
