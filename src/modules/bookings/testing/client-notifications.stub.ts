import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';

/** Client notifications that queue nothing; every staff email is on, as by default. */
export function clientNotificationsStub(
  email: Partial<{
    staffCreated: boolean;
    staffRescheduled: boolean;
    staffCancelled: boolean;
  }> = {},
) {
  return {
    queueSelfEvent: vi.fn().mockResolvedValue(undefined),
    queueStaffNotice: vi.fn().mockResolvedValue(undefined),
    queueReviewRequest: vi.fn().mockResolvedValue(undefined),
    emailSettings: vi.fn().mockResolvedValue({
      staffCreated: true,
      staffRescheduled: true,
      staffCancelled: true,
      ...email,
    }),
    smsSummary: vi.fn().mockResolvedValue(new Map()),
  } satisfies Partial<Record<keyof ClientNotificationsFacade, unknown>>;
}
