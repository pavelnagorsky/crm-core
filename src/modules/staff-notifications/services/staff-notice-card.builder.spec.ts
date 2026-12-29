import {
  AiNoticeKind,
  BookingStatus,
  BusinessType,
  CancelledBy,
  StaffKind,
  StaffNotificationKind,
  TelegramCard,
  UserRole,
} from '@prisma/client';
import { LocaleService } from '../../../shared/i18n/locale.service.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { PermissionScope } from '../../access/enums/permission-scope.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { StaffAccessService } from '../../staff/services/staff-access.service.js';
import { cardRow } from '../../telegram/testing/telegram-rows.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { StaffNoticeCardPayload } from '../interfaces/staff-notice-card-payload.interface.js';
import {
  bookingData,
  bookingLink,
} from '../rules/staff-notification-data.rules.js';
import { cardBooking, cardBookingItem, NOW } from '../testing/card-booking.js';
import { StaffNoticeCardAccess } from './staff-notice-card-access.service.js';
import { StaffNoticeCardBuilder } from './staff-notice-card.builder.js';
import { StaffNotificationTextService } from './staff-notification-text.service.js';

const { READ, READ_WRITE } = PermissionAccess;

const locale = new LocaleService();
locale.onModuleInit();

const location = {
  id: 'loc',
  name: 'Центр',
  timezone: 'Europe/Minsk',
  businessType: BusinessType.BEAUTY_SALON,
  personTerm: null,
  resourceTerm: null,
};

/** Maria runs the location; Olga is a master who books her own clients. */
const PEOPLE = {
  maria: {
    bookings: 'ALL',
    permissions: {
      [`${PermissionScope.LOCATION}:loc`]: {
        [Claim.BOOKING]: READ_WRITE,
        [Claim.REVIEW]: READ,
      },
    },
  },
  /** Runs the location and sees the clients. */
  anna: {
    bookings: 'ALL',
    permissions: {
      [`${PermissionScope.LOCATION}:loc`]: { [Claim.BOOKING]: READ_WRITE },
      [`${PermissionScope.SHARED}:brand`]: { [Claim.CLIENT]: READ },
    },
  },
  /** Reads own bookings only: neither answers nor sees the clients. */
  vera: {
    bookings: 'OWN',
    permissions: {
      [`${PermissionScope.LOCATION}:loc`]: { [Claim.BOOKING_OWN]: READ },
    },
  },
  olga: {
    bookings: 'OWN',
    permissions: {
      [`${PermissionScope.LOCATION}:loc`]: { [Claim.BOOKING_OWN]: READ_WRITE },
    },
  },
};

function requestCard(
  overrides: Partial<TelegramCard> = {},
  payload: Partial<StaffNoticeCardPayload> = {},
): TelegramCard {
  const sent: StaffNoticeCardPayload = {
    notificationId: 'n1',
    onRequest: false,
    coalesce: false,
    byClient: true,
    data: bookingData(StaffNotificationKind.BOOKING_REQUESTED, cardBooking()),
    link: bookingLink('loc', 'b1'),
    reviewId: null,
    ...payload,
  };
  return cardRow({
    brandId: 'brand',
    locationId: 'loc',
    bookingId: 'b1',
    payload: sent as unknown as TelegramCard['payload'],
    ...overrides,
  });
}

const sent = { messageId: 5n } as unknown as Partial<TelegramCard>;

function setup(
  booking: StaffNoticeCardBooking | null = cardBooking(),
  people: Partial<typeof PEOPLE> = PEOPLE,
) {
  const accessOf = (userId: string) => people[userId as keyof typeof people];
  const access = {
    userAccess: vi.fn(async (userId: string) => ({
      role: UserRole.USER,
      brandMemberships: [],
      locationMemberships: [{ locationId: 'loc', brandId: 'brand' }],
      permissions: accessOf(userId)?.permissions ?? {},
    })),
    staffNotificationAccess: vi.fn(async (userId: string) => {
      const person = accessOf(userId);
      return person
        ? {
            bookings: person.bookings,
            manageBookings: false,
            manageSettings: false,
            inventory: false,
            loyalty: false,
            staffSchedule: false,
            manageTeam: false,
            master: person.bookings === 'OWN',
            owner: false,
            locationCount: 1,
          }
        : null;
    }),
    staffNotificationBrandAccess: vi.fn(async (userId: string) =>
      userId === 'maria' ? { bookings: 'ALL', owner: true } : null,
    ),
  };
  const bookingAccess = new BookingAccessService(
    new StaffAccessService({
      resolveOwnProfile: async (_id: string, userId: string) => ({
        id: `s-${userId}`,
      }),
    } as never),
  );
  const cards = { registerBuilder: vi.fn() };
  const history = {
    clientSummary: vi.fn(async () => ({
      visits: 4,
      lastVisit: { booking: { startAt: new Date('2026-11-12T10:00:00Z') } },
    })),
  };
  const reader = {
    cardBooking: vi.fn(async () => booking),
    reviewForCard: vi.fn(async () => ({ text: 'Отлично', unanswered: true })),
    location: vi.fn(async () => location),
  };
  const places = {
    find: vi.fn(async (): Promise<object | null> => location),
    label: vi.fn(async () => 'Центр'),
  };
  const assistant = {
    answersReviews: vi.fn(async () => false),
  };
  const builder = new StaffNoticeCardBuilder(
    cards as never,
    new StaffNoticeCardAccess(access as never, bookingAccess),
    assistant as never,
    bookingAccess,
    history as never,
    reader as never,
    places as never,
    new StaffNotificationTextService({} as never, locale),
    { support: () => 'https://t.me/klendo_support_bot' } as never,
    { get: () => ({ domain: 'https://app.example.com' }) } as never,
  );
  return { builder, places, history, reader, assistant };
}

type Step = StaffNoticeCardBooking['steps'][number];

const step = (status: BookingStatus, overrides: Partial<Step> = {}): Step => ({
  status,
  at: NOW,
  actorName: 'Мария Петрова',
  actorRole: AuditActorRole.STAFF,
  automatic: false,
  ...overrides,
});
const asked = step(BookingStatus.PENDING, {
  actorName: 'Анна',
  actorRole: AuditActorRole.CLIENT,
});

const confirmed = cardBooking({
  status: BookingStatus.CONFIRMED,
  version: 8,
  steps: [asked, step(BookingStatus.CONFIRMED)],
});

describe('StaffNoticeCardBuilder', () => {
  it('a request: the visit, the wish, the visits of the client and the answers', async () => {
    const { builder } = setup();
    const screen = await builder.build(requestCard(), 'maria', NOW);
    expect(screen).toEqual({
      kind: 'card',
      data: {
        id: 'card-1',
        version: '7',
        text: {
          tone: 'wait',
          title: 'Ждёт подтверждения',
          subject: 'Анна К.',
          when: 'Завтра, 5 декабря · 14:00-15:30',
          changes: [],
          lines: ['Маникюр с покрытием, мастер Ольга'],
          quote: 'Можно нюдовый?',
          place: 'Центр · 4 визита, последний 12 ноября',
        },
        actions: ['confirm', 'move', 'cancel'],
        phoneUnverified: false,
        url: 'https://app.example.com/app/locations/loc/bookings/b1?notification=n1',
        supportUrl: null,
        freed: null,
        links: [],
        opens: 'b1',
      },
    });
  });

  it('a master answers for own bookings', async () => {
    const { builder } = setup();
    const { data } = (await builder.build(requestCard(), 'olga', NOW))!;
    expect(data.actions).toEqual(['confirm', 'move', 'cancel']);
  });

  it('someone who only reads own bookings: no answers, no wish and no visits', async () => {
    const { builder, history } = setup(
      cardBooking({ items: [{ ...cardBookingItem, staffUserId: 'vera' }] }),
    );
    const { data } = (await builder.build(requestCard(), 'vera', NOW))!;
    expect(data).toMatchObject({
      actions: [],
      text: { quote: null, place: 'Центр' },
    });
    expect(history.clientSummary).not.toHaveBeenCalled();
  });

  it('answered by a colleague: the final look with who and when', async () => {
    const { builder } = setup(confirmed);
    const { data } = (await builder.build(requestCard(sent), 'olga', NOW))!;
    expect(data).toMatchObject({
      version: '8',
      actions: [],
      text: {
        tone: 'good',
        title: 'Подтверждена',
        quote: null,
        place: 'Центр · кто ответил: Мария, 12:41',
      },
    });
  });

  describe('who answered', () => {
    const later = new Date('2026-12-05T13:00:00Z');
    const olga = { at: later, actorName: 'Ольга Ким' };
    const placeOf = async (
      status: BookingStatus,
      steps: Step[],
      now = later,
    ): Promise<string | null> => {
      const { builder } = setup(cardBooking({ status, steps }));
      return (await builder.build(requestCard(sent), 'maria', now))!.data.text
        .place;
    };
    const { PENDING, CONFIRMED, COMPLETED, NO_SHOW, CANCELLED } = BookingStatus;
    const byMaria = 'Центр · кто ответил: Мария, 4 декабря, 12:41';

    it.each([
      ['the system completed the visit', COMPLETED, { automatic: true }],
      ['another person completed it', COMPLETED, olga],
      ['another person marked a no-show', NO_SHOW, olga],
    ])('%s: still the one who confirmed', async (_name, status, last) => {
      await expect(
        placeOf(status, [asked, step(CONFIRMED), step(status, last)]),
      ).resolves.toBe(byMaria);
    });

    it('asked again after a move: the answer to the last request', async () => {
      await expect(
        placeOf(CONFIRMED, [
          asked,
          step(CONFIRMED),
          step(PENDING, { actorRole: AuditActorRole.CLIENT }),
          step(CONFIRMED, { actorName: ' Ольга  Ким' }),
        ]),
      ).resolves.toBe('Центр · кто ответил: Ольга, 4 декабря, 12:41');
    });

    it.each([
      [
        'cancelled by another later',
        CANCELLED,
        [step(CONFIRMED), step(CANCELLED, olga)],
      ],
      [
        'brought back by another',
        CONFIRMED,
        [step(CANCELLED), step(CONFIRMED, olga)],
      ],
      ['nobody has answered', CONFIRMED, []],
      [
        'confirmed by the system',
        CONFIRMED,
        [step(CONFIRMED, { automatic: true })],
      ],
    ])('%s: no name', async (_name, status, rest) => {
      await expect(placeOf(status, [asked, ...rest])).resolves.toBe('Центр');
    });
  });

  it('a no-show is not a confirmed visit', async () => {
    const { builder } = setup(cardBooking({ status: BookingStatus.NO_SHOW }));
    const { data } = (await builder.build(requestCard(sent), 'maria', NOW))!;
    expect(data.text).toMatchObject({ title: 'Неявка', tone: 'check' });
  });

  it('the visits of the client only before the visit', async () => {
    const created = requestCard(sent, {
      data: bookingData(StaffNotificationKind.BOOKING_CREATED, cardBooking()),
    });
    const after = new Date('2026-12-05T11:00:00Z');
    const placeOf = async (status: BookingStatus, now: Date) =>
      (await setup(cardBooking({ status })).builder.build(
        created,
        'maria',
        now,
      ))!.data.text.place;
    await expect(placeOf(BookingStatus.CONFIRMED, NOW)).resolves.toBe(
      'Центр · 4 визита, последний 12 ноября',
    );
    await expect(placeOf(BookingStatus.CONFIRMED, after)).resolves.toBe(
      'Центр',
    );
    await expect(placeOf(BookingStatus.COMPLETED, NOW)).resolves.toBe('Центр');
  });

  it('a client cancelled: the time is free again; a class keeps its time', async () => {
    const cancelled = {
      status: BookingStatus.CANCELLED,
      cancelledBy: CancelledBy.CLIENT,
    };
    const build = async (booking: StaffNoticeCardBooking) =>
      (await setup(booking).builder.build(requestCard(sent), 'maria', NOW))!
        .data;
    await expect(build(cardBooking(cancelled))).resolves.toMatchObject({
      text: { title: 'Отменена клиентом' },
      freed: { location: 'loc', day: '2026-12-05' },
    });
    await expect(
      build(cardBooking({ ...cancelled, groupSessionId: 'class' })),
    ).resolves.toMatchObject({ freed: null });
  });

  it('tells why the client cancelled in their words, a reason of the salon stays inside', async () => {
    const quoteOf = async (cancelledBy: CancelledBy, deleted = false) => {
      const booking = cardBooking({
        status: BookingStatus.CANCELLED,
        cancelledBy,
        cancellationReason: ' Заболела ',
        deleted,
      });
      const { builder } = setup(booking);
      const card = await builder.build(requestCard(sent), 'maria', NOW);
      return card!.data.text.quote;
    };
    expect(await quoteOf(CancelledBy.CLIENT)).toBe('Заболела');
    expect(await quoteOf(CancelledBy.STAFF)).toBeNull();
    expect(await quoteOf(CancelledBy.CLIENT, true)).toBeNull();
  });

  it.each([
    ['a class', { groupSessionId: 'class' }],
    [
      'several masters',
      {
        items: [
          cardBookingItem,
          { ...cardBookingItem, staffId: 's-dmitry', staffName: 'Дмитрий' },
        ],
      },
    ],
  ])('%s is not moved from the bot', async (_name, overrides) => {
    const { builder } = setup(cardBooking(overrides));
    const { data } = (await builder.build(requestCard(), 'maria', NOW))!;
    expect(data.actions).toEqual(['confirm', 'cancel']);
  });

  it('a room is moved like a master', async () => {
    const { builder } = setup(
      cardBooking({
        items: [{ ...cardBookingItem, staffKind: StaffKind.RESOURCE }],
      }),
    );
    const { data } = (await builder.build(requestCard(), 'maria', NOW))!;
    expect(data.actions).toContain('move');
  });

  describe('a card in the chat always ends in a true state', () => {
    it('the time has passed', async () => {
      const { builder } = setup();
      const later = new Date('2026-12-05T11:00:00Z');
      const { data } = (await builder.build(
        requestCard(sent),
        'maria',
        later,
      ))!;
      expect(data).toMatchObject({
        actions: [],
        text: { title: 'Заявка без ответа' },
      });
    });

    it('the booking is deleted, softly or for good', async () => {
      for (const booking of [cardBooking({ deleted: true }), null]) {
        const { builder } = setup(booking);
        const { data } = (await builder.build(
          requestCard(sent),
          'maria',
          NOW,
        ))!;
        expect(data).toMatchObject({
          actions: [],
          freed: null,
          text: { title: 'Отменена' },
        });
      }
    });

    it('the person has lost the right: the status without actions, link and words of the client', async () => {
      const { builder } = setup(confirmed, {});
      const { data } = (await builder.build(requestCard(sent), 'olga', NOW))!;
      expect(data).toMatchObject({
        actions: [],
        url: null,
        phoneUnverified: false,
        text: { title: 'Подтверждена', quote: null },
      });
    });

    it('the person has lost the right: the time and the master stay those they were told', async () => {
      const { builder } = setup(
        {
          ...confirmed,
          startAt: new Date('2026-12-06T08:00:00Z'),
          endAt: new Date('2026-12-06T09:00:00Z'),
          clientFirstName: 'Вера',
          items: [
            {
              ...cardBookingItem,
              staffName: 'Дмитрий',
              staffUserId: 'dmitry',
              serviceTitle: 'Педикюр',
            },
          ],
        },
        {},
      );
      const { data } = (await builder.build(requestCard(sent), 'olga', NOW))!;
      expect(data.text).toMatchObject({
        title: 'Подтверждена',
        tone: 'good',
        subject: 'Анна К.',
        when: 'Завтра, 5 декабря · 14:00-15:30',
        changes: [],
        lines: ['Маникюр с покрытием, мастер Ольга'],
      });
    });

    it('the visit went to another master', async () => {
      const { builder } = setup(
        cardBooking({
          items: [{ ...cardBookingItem, staffUserId: 'dmitry' }],
        }),
      );
      const { data } = (await builder.build(requestCard(sent), 'olga', NOW))!;
      expect(data).toMatchObject({ actions: [], url: null });
    });

    it('the location is deleted', async () => {
      const { builder, places } = setup(confirmed, {});
      places.find.mockResolvedValue(null);
      await expect(
        builder.build(requestCard(sent), 'maria', NOW),
      ).resolves.toMatchObject({ data: { actions: [], url: null } });
    });
  });

  describe('a card not sent yet is not sent', () => {
    it.each([
      ['answered', confirmed, NOW],
      ['deleted', null, NOW],
      ['its time has passed', cardBooking(), new Date('2026-12-05T11:00:00Z')],
    ])('%s', async (_name, booking, now) => {
      const { builder } = setup(booking);
      await expect(
        builder.build(requestCard(), 'maria', now),
      ).resolves.toBeNull();
    });

    it('to a person without access', async () => {
      const { builder } = setup(cardBooking(), {});
      await expect(
        builder.build(requestCard(), 'maria', NOW),
      ).resolves.toBeNull();
    });
  });

  it('the text of a review only for who reads reviews', async () => {
    const review = requestCard(
      { bookingId: null },
      {
        data: {
          kind: StaffNotificationKind.REVIEW_CREATED,
          rating: 5,
          clientName: 'Анна К.',
          serviceTitle: null,
          staffName: 'Ольга',
          startAt: null,
          endAt: null,
        } as never,
        reviewId: 'r1',
      },
    );
    const quote = async (userId: string) =>
      (await setup().builder.build(review, userId, NOW))?.data.text.quote;
    await expect(quote('maria')).resolves.toBe('Отлично');
    await expect(quote('olga')).resolves.toBeFalsy();
  });

  it('only the notice of the subscription and what was asked for are sent for a closed business', () => {
    const { builder } = setup();
    expect(builder.sendsWhenClosed(requestCard({}, { onRequest: true }))).toBe(
      true,
    );
    expect(builder.sendsWhenClosed(requestCard())).toBe(false);
    expect(
      builder.sendsWhenClosed(
        requestCard(
          {},
          {
            data: { kind: StaffNotificationKind.SUBSCRIPTION_NOTICE } as never,
          },
        ),
      ),
    ).toBe(true);
  });

  it('the AI stops: a way to write to Klendo, while the person may see the notice', async () => {
    const aiCard = (
      overrides: Partial<TelegramCard> = {},
      renewsOn: string | null = '2027-01-01',
    ) =>
      requestCard(
        { bookingId: null, locationId: null, ...overrides },
        {
          data: {
            kind: StaffNotificationKind.AI_NOTICE,
            notice: AiNoticeKind.REQUESTS_OVER,
            requests: { used: 100, limit: 100, renewsOn },
          },
        },
      );
    const { builder } = setup();
    const { data } = (await builder.build(aiCard(), 'maria', NOW))!;
    expect(data).toMatchObject({
      text: { title: 'Запросы к ИИ закончились' },
      supportUrl: 'https://t.me/klendo_support_bot',
    });
    const stranger = await builder.build(aiCard(sent), 'olga', NOW);
    expect(stranger?.data.supportUrl).toBeNull();
    // A trial gets more with the plan, not by a letter.
    const trial = await builder.build(aiCard({}, null), 'maria', NOW);
    expect(trial?.data).toMatchObject({
      text: { title: 'Пробные запросы к ИИ закончились' },
      supportUrl: null,
    });
  });

  describe('buttons under a card', () => {
    const cancelled = cardBooking({
      status: BookingStatus.CANCELLED,
      cancelledBy: CancelledBy.CLIENT,
    });
    const cancelledCard = requestCard(
      {},
      {
        data: bookingData(StaffNotificationKind.BOOKING_CANCELLED, cancelled),
      },
    );

    it('«Кого позвать?» under the freed time, for who may invite', async () => {
      const { builder } = setup(cancelled);
      const without = await builder.build(cancelledCard, 'maria', NOW);
      expect(without?.data.actions).toEqual([]);
      const { data } = (await builder.build(cancelledCard, 'anna', NOW))!;
      expect(data).toMatchObject({
        actions: ['invite'],
        freed: { location: 'loc', day: '2026-12-05' },
      });
    });

    it('is not offered under a visit that takes place', async () => {
      const { builder } = setup();
      const { data } = (await builder.build(requestCard(), 'anna', NOW))!;
      expect(data.actions).not.toContain('invite');
    });

    const reviewCard = requestCard(
      { bookingId: null },
      {
        data: {
          kind: StaffNotificationKind.REVIEW_CREATED,
          rating: 5,
        } as unknown as StaffNoticeCardPayload['data'],
        reviewId: 'r1',
      },
    );

    it('«Ответить с ИИ» under a review without a reply', async () => {
      const { builder, assistant, reader } = setup();
      assistant.answersReviews.mockResolvedValue(true);
      const { data } = (await builder.build(reviewCard, 'maria', NOW))!;
      expect(data.actions).toEqual(['reviewReply']);
      reader.reviewForCard.mockResolvedValue({
        text: 'Отлично',
        unanswered: false,
      });
      const replied = await builder.build(reviewCard, 'maria', NOW);
      expect(replied?.data).toMatchObject({
        actions: [],
        text: { quote: 'Отлично' },
      });
    });
  });
});

describe('the card of a client who is late', () => {
  /** 13:40 in Minsk, the visit is at 14:00. */
  const near = new Date('2026-12-05T10:40:00Z');
  const lateCard = requestCard({
    payload: {
      notificationId: 'n1',
      onRequest: false,
      coalesce: false,
      byClient: true,
      data: {
        ...bookingData(StaffNotificationKind.CLIENT_LATE, cardBooking()),
        lateMinutes: 20,
      },
      link: bookingLink('loc', 'b1'),
      reviewId: null,
    } as unknown as TelegramCard['payload'],
  });
  const late = { minutes: 20, answer: null };
  const { COMPLETED, CONFIRMED, PENDING, NO_SHOW } = BookingStatus;
  const drawn = async (
    over: Partial<StaffNoticeCardBooking>,
    now = near,
    card: Partial<TelegramCard> = {},
  ) =>
    (
      await setup(
        cardBooking({ status: CONFIRMED, late, ...over }),
      ).builder.build({ ...lateCard, ...card }, 'olga', now)
    )?.data;

  it('waits for «Ждём» or another time', async () => {
    await expect(drawn({})).resolves.toMatchObject({
      text: { tone: 'wait', title: 'Клиент задержится на 20 мин' },
      actions: ['wait', 'move'],
    });
  });

  it('answers the request too while its time has not come', async () => {
    const actions = async (now: Date) =>
      (await drawn({ status: PENDING }, now))?.actions;
    await expect(actions(near)).resolves.toEqual([
      'wait',
      'confirm',
      'move',
      'cancel',
    ]);
    // The visit has begun without the client.
    const begun = new Date('2026-12-05T11:10:00Z');
    await expect(actions(begun)).resolves.toEqual(['wait', 'move']);
  });

  it('has nothing to answer once the client said other minutes or the hour has passed', async () => {
    // Another card is about the new minutes.
    await expect(
      drawn({ late: { minutes: 30, answer: null } }),
    ).resolves.toMatchObject({ actions: ['move'] });
    const later = new Date('2026-12-05T12:30:00Z');
    expect((await drawn({}, later))?.actions).not.toContain('wait');
  });

  it('names who has answered, and asks no more', async () => {
    const answer = { at: near, name: 'Ольга Петрова' };
    const data = await drawn({ late: { minutes: 20, answer } }, near, sent);
    expect(data).toMatchObject({
      text: {
        tone: 'good',
        lines: ['Маникюр с покрытием, мастер Ольга', 'Клиенту ответили: ждём'],
        place: 'Центр · кто ответил: Ольга, 13:40',
      },
      actions: ['move'],
    });
  });

  it('keeps its words once the visit is over', async () => {
    const answer = { at: near, name: 'Ольга Петрова' };
    const over = { status: COMPLETED, late: { minutes: 20, answer } };
    await expect(drawn(over, near, sent)).resolves.toMatchObject({
      text: { tone: 'good', title: 'Клиент задержится на 20 мин' },
      actions: [],
    });
  });

  it.each([
    ['moved', { startAt: new Date('2026-12-05T12:00:00Z'), late: null }],
    ['closed', { status: NO_SHOW }],
  ])('is over once the visit is %s', async (_, over) => {
    await expect(drawn(over)).resolves.toBeUndefined();
    const shown = await drawn(over, near, sent);
    expect(shown?.text.title).not.toContain('задержится');
    expect(shown?.actions).toEqual([]);
  });
});
