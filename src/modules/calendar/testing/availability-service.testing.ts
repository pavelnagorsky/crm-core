import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { CalendarCalculator } from '../calculators/calendar.calculator.js';
import { SlotEngine } from '../calculators/slot-engine.js';
import { AvailabilityLoader } from '../services/availability/availability-loader.service.js';
import { CalendarAvailabilityService } from '../services/availability/calendar-availability.service.js';
import { SlotSelectionService } from '../services/availability/slot-selection.service.js';

/**
 * A real availability service over mocked reads, for unit specs. `schedule` gives the work of the
 * staff (`effectiveShifts`), `occupancy` lists the booking items (no visits by default).
 */
export function availabilityServiceOf(deps: {
  db: unknown;
  staff: unknown;
  schedule: unknown;
  locations: unknown;
  catalog?: unknown;
  occupancy?: unknown;
  /** Group sessions (`listHeld`); none by default. */
  groupSessions?: unknown;
}): CalendarAvailabilityService {
  const occupancy = deps.occupancy ?? {
    listBooked: vi.fn().mockResolvedValue([]),
  };
  return new CalendarAvailabilityService(
    deps.staff as never,
    deps.locations as never,
    new SlotSelectionService(
      deps.staff as never,
      deps.locations as never,
      (deps.catalog ?? {}) as never,
    ),
    new AvailabilityLoader(
      testDb(deps.db),
      deps.schedule as never,
      occupancy as never,
      (deps.groupSessions ?? {
        listHeld: vi.fn().mockResolvedValue([]),
      }) as never,
      new CalendarCalculator(),
    ),
    new SlotEngine(),
  );
}
