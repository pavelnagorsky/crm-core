import { StaffNotificationsFacade } from '../../staff-notifications/staff-notifications.facade.js';

/** Staff notifications that record calls and deliver nothing. */
export function staffNotificationsStub() {
  return {
    clientBookingAction: vi.fn().mockResolvedValue(undefined),
    staffBookingChange: vi.fn().mockResolvedValue(undefined),
    reviewCreated: vi.fn().mockResolvedValue(undefined),
    smsFailed: vi.fn().mockResolvedValue(undefined),
  } satisfies Partial<Record<keyof StaffNotificationsFacade, unknown>>;
}
