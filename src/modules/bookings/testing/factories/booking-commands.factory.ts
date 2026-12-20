import { vi } from 'vitest';
import { BillingFacade } from '../../../billing/billing.facade.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { LoyaltyFacade } from '../../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../../orders/orders.facade.js';
import { PricingFacade } from '../../../pricing/pricing.facade.js';
import { BookingCommands } from '../../booking-commands.js';
import { BookingAbonementService } from '../../services/booking-abonement.service.js';
import { BookingEventsService } from '../../services/booking-events.service.js';
import { BookingPhoneGuardService } from '../../services/booking-phone-guard.service.js';
import { BookingSchedulingService } from '../../services/booking-scheduling.service.js';
import { BookingSelectionService } from '../../services/booking-selection.service.js';
import { StaffDayLock } from '../../../calendar/services/availability/staff-day-lock.service.js';
import { PublicBookingRateLimiter } from '../../services/public-booking-rate-limiter.js';
import { BookingCreatePreparation } from '../../services/write/booking-create-preparation.service.js';
import { BookingPaymentService } from '../../services/write/booking-payment.service.js';
import { BookingStore } from '../../services/write/booking-store.service.js';
import { VisitGuards } from '../../services/write/visit-guards.service.js';
import { CalendarFacade } from '../../../calendar/calendar.facade.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { BookingStatusStepWriter } from '../../services/write/booking-status-step.writer.js';

/** The graph of BookingCommands over the given collaborators, for unit specs. */
export function bookingCommandsOf(deps: {
  db: unknown;
  clients: unknown;
  locations: unknown;
  selection: BookingSelectionService;
  scheduling: BookingSchedulingService;
  calendar: unknown;
  pricing: PricingFacade;
  orders: unknown;
  events: BookingEventsService;
  phoneGuard: unknown;
  loyalty: unknown;
  abonements: unknown;
  billing?: unknown;
  limiter?: unknown;
  bookingPayment?: unknown;
  /** The caller's staff profiles (the creator of a manual visit); none by default. */
  staff?: unknown;
  /** Status path writer; a stub by default. */
  statusSteps?: unknown;
}): BookingCommands {
  // No booking was made with the request key yet, unless the spec says otherwise.
  type BookingTable = { booking?: { findUnique?: ReturnType<typeof vi.fn> } };
  const withoutReplay = (client: BookingTable) => {
    client.booking ??= {};
    client.booking.findUnique ??= vi.fn().mockResolvedValue(null);
    return client;
  };
  type Transaction = (
    run: (tx: BookingTable) => unknown,
    ...rest: unknown[]
  ) => unknown;
  const db = withoutReplay(deps.db as BookingTable) as BookingTable & {
    $transaction?: Transaction;
  };
  const transaction = db.$transaction;
  if (transaction)
    db.$transaction = vi.fn<Transaction>((run, ...rest) =>
      transaction.call(db, (tx) => run(withoutReplay(tx)), ...rest),
    );
  const clients = {
    // Online: the client is looked up by phone before the transaction, created in it.
    findByPhoneForBooking: vi.fn().mockResolvedValue(null),
    ...(deps.clients as object),
  } as unknown as ClientsService;
  const bookingPayment = (deps.bookingPayment ?? {
    plan: vi.fn().mockResolvedValue(null),
  }) as BookingPaymentService;
  const locations = deps.locations as LocationService;
  const preparation = new BookingCreatePreparation(
    clients,
    locations,
    deps.selection,
    deps.scheduling,
    deps.phoneGuard as BookingPhoneGuardService,
    deps.orders as OrdersFacade,
    deps.pricing,
    deps.loyalty as LoyaltyFacade,
    deps.abonements as BookingAbonementService,
    (deps.staff ?? {
      accessProfilesForUser: vi.fn().mockResolvedValue([]),
    }) as StaffService,
    {} as never,
  );
  const guards = new VisitGuards(
    deps.pricing,
    new StaffDayLock(),
    deps.calendar as CalendarFacade,
    deps.scheduling,
    clients,
    {} as never,
    {} as never,
  );
  const store = new BookingStore(
    deps.db as DatabaseService,
    { nextForLocation: vi.fn().mockResolvedValue(1) } as never,
    deps.orders as OrdersFacade,
    bookingPayment,
    deps.events,
    (deps.statusSteps ?? {
      write: vi.fn().mockResolvedValue(undefined),
    }) as BookingStatusStepWriter,
    {} as never,
  );
  return new BookingCommands(
    deps.db as DatabaseService,
    (deps.limiter ?? {
      assertAllowed: vi.fn().mockResolvedValue(undefined),
    }) as PublicBookingRateLimiter,
    locations,
    (deps.billing ?? {
      isOnlineBookingOpen: vi.fn().mockResolvedValue(true),
    }) as BillingFacade,
    preparation,
    guards,
    store,
    bookingPayment,
  );
}
