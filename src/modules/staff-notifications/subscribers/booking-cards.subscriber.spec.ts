import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { expectOrderIndependent } from '../../domain-events/testing/expect-order-independent.js';
import {
  BOOKING_STATE_EVENTS,
  BookingPaid,
} from '../../bookings/events/booking.events.js';
import { ON_DOMAIN_EVENT } from '../../domain-events/constants/domain-events.constants.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import {
  BookingClientLate,
  BookingLateAnswered,
} from '../../booking-lateness/events/booking-lateness.events.js';
import { BookingCardsSubscriber } from './booking-cards.subscriber.js';

type Event = DomainEventMessage<{ bookingId: string }>;

function event(
  type: string,
  occurredAt: string,
  actor: DomainEventMessage['actor'],
): Event {
  return {
    id: `${type}-${occurredAt}`,
    type,
    version: 1,
    occurredAt,
    brandId: 'brand',
    locationId: 'loc',
    actor,
    subject: null,
    data: { bookingId: 'b1' },
  };
}

const maria = { id: 'maria', name: 'Мария', role: AuditActorRole.STAFF };
const client = { name: 'Анна', role: AuditActorRole.CLIENT };

/** Notifications of Maria and Olga about the booking and the cards asked to be drawn again. */
function setup() {
  const world = { notices: [] as Notice[], refreshed: new Set<string>() };
  const rows = {
    transaction: (work: (tx: object) => Promise<void>) => work({}),
    markBookingRead: vi.fn(
      async (userId: string, _bookingId: string, at: Date) => {
        for (const notice of world.notices)
          if (notice.userId === userId && notice.deliveredAt <= at)
            notice.read = true;
      },
    ),
  };
  const cards = {
    refreshBooking: vi.fn(async (bookingId: string) => {
      world.refreshed.add(bookingId);
    }),
    refreshSource: vi.fn(async (_kind: string, clientId: string) => {
      world.refreshed.add(clientId);
    }),
  };
  return {
    world,
    rows,
    cards,
    subscriber: new BookingCardsSubscriber(
      rows as never,
      cards as never,
      { clientIdOf: async () => 'client' } as never,
    ),
  };
}

interface Notice {
  userId: string;
  deliveredAt: Date;
  read: boolean;
}

describe('BookingCardsSubscriber', () => {
  it('ends the same in any order: read is what the person had when they acted', async () => {
    const { world, subscriber } = setup();
    const notice = (userId: string, at: string): Notice => ({
      userId,
      deliveredAt: new Date(at),
      read: false,
    });
    await expectOrderIndependent({
      events: [
        event('booking.created', '2026-12-04T09:00:00.000Z', client),
        event('booking.confirmed', '2026-12-04T10:00:00.000Z', maria),
        event('booking.paid', '2026-12-04T10:30:00.000Z', maria),
        event('booking.rescheduled', '2026-12-04T11:00:00.000Z', client),
      ],
      arrange: async () => {
        world.refreshed.clear();
        world.notices = [
          notice('maria', '2026-12-04T09:00:05.000Z'),
          // About the move of the client: Maria has not acted since.
          notice('maria', '2026-12-04T11:00:05.000Z'),
          notice('olga', '2026-12-04T09:00:05.000Z'),
        ];
      },
      deliver: (item) => subscriber.onBookingChanged(item),
      read: async () => ({
        read: world.notices.map((item) => item.read),
        refreshed: [...world.refreshed],
      }),
    });
    expect(world.notices.map((item) => item.read)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('hears everything that changes the version of a booking, a payment and a late client too', () => {
    const types = Reflect.getMetadata(
      ON_DOMAIN_EVENT,
      BookingCardsSubscriber.prototype.onBookingChanged,
    ) as DomainEventType<unknown>[];
    expect(types.map(({ type }) => type)).toEqual(
      [
        ...BOOKING_STATE_EVENTS,
        BookingPaid,
        BookingClientLate,
        BookingLateAnswered,
      ].map(({ type }) => type),
    );
  });

  it('a change by a client reads nothing for anybody', async () => {
    const { rows, cards, subscriber } = setup();
    await subscriber.onBookingChanged(
      event('booking.cancelled', '2026-12-04T10:00:00.000Z', client),
    );
    expect(rows.markBookingRead).not.toHaveBeenCalled();
    expect(cards.refreshBooking).toHaveBeenCalledWith('b1', expect.anything());
  });
});
