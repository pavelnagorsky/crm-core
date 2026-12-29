import { AiAccessLevel, BookingStatus, BusinessRole } from '@prisma/client';
import { BookingWithItems } from '../../../../bookings/interfaces/booking-with-items.interface.js';
import { BookingAccessService } from '../../../../bookings/services/booking-access.service.js';
import { booking } from '../../../../bookings/testing/factories/booking.factory.js';
import { StaffAccessService } from '../../../../staff/services/staff-access.service.js';
import { ToolRunContext } from '../../../interfaces/tool-run-context.interface.js';
import { testLinks } from '../../../testing/test-links.js';
import { testLocale } from '../../../testing/test-locale.js';
import {
  LOCATION_ID,
  NOW,
  runContext,
} from '../../operations/testing/operations-tool-context.js';
import { BookingActionSupport } from '../booking-action-support.js';
import { CalendarBlockAccessService } from '../../../../calendar/services/events/calendar-block-access.service.js';

export {
  LOCATION,
  LOCATION_ID,
  NOW,
} from '../../operations/testing/operations-tool-context.js';

export const BOOKING_ID = '00000000-0000-4000-8000-0000000000c1';
export const STAFF_ID = '00000000-0000-4000-8000-0000000000a1';
export const CLIENT_ID = '00000000-0000-4000-8000-0000000000d1';
export const SERVICE_ID = '00000000-0000-4000-8000-0000000000e1';

/** A WRITE connection in the only location, by a person with the role there. */
export function writeContext(
  role: BusinessRole = BusinessRole.OWNER,
  overrides: Partial<ToolRunContext> = {},
): ToolRunContext {
  return runContext(role, { level: AiAccessLevel.WRITE, ...overrides });
}

/** Tomorrow 13:00-14:00 in Minsk, confirmed, version 4, Anna with Мария. */
export function visit(
  overrides: Partial<BookingWithItems> = {},
): BookingWithItems {
  return booking({
    id: BOOKING_ID,
    locationId: LOCATION_ID,
    startAt: new Date('2026-12-23T10:00:00Z'),
    endAt: new Date('2026-12-23T11:00:00Z'),
    status: BookingStatus.CONFIRMED,
    clientFirstName: 'Анна',
    clientLastName: 'Ковалёва',
    clientId: CLIENT_ID,
    clientEmail: 'anna@example.com',
    version: 4,
    createdAt: new Date('2026-12-20T10:00:00Z'),
    updatedAt: NOW,
    item: { staffId: STAFF_ID, staffName: 'Мария' },
    ...overrides,
  } as never);
}

/** The booking access of the routes over a staff mock: «own» staff resolve to `ownStaffId`. */
export function bookingAccess(ownStaffId = STAFF_ID): BookingAccessService {
  return new BookingAccessService(
    new StaffAccessService({
      resolveOwnProfile: vi.fn(async () => ({ id: ownStaffId })),
    } as never),
  );
}

/** The block access of the routes over the same staff mock. */
export function blockAccess(ownStaffId = STAFF_ID): CalendarBlockAccessService {
  return new CalendarBlockAccessService(
    new StaffAccessService({
      resolveOwnProfile: vi.fn(async () => ({ id: ownStaffId })),
    } as never),
    {} as never,
  );
}

/** The support of the actions over a bookings mock: find and versionOf. */
export function actionSupport(bookings: object): BookingActionSupport {
  return new BookingActionSupport(
    bookings as never,
    bookingAccess(),
    testLocale(),
    testLinks(),
  );
}
