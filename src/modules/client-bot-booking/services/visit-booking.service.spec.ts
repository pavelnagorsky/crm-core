import { HttpStatus } from '@nestjs/common';
import { ClientBotDraft } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { OLD_BUTTON } from '../../client-bot/constants/client-bot.constants.js';
import { DraftOutcome } from '../enums/draft-outcome.enum.js';
import { booking, card, place, step, visit } from '../testing/fixtures.js';
import { VisitBooking } from './visit-booking.service.js';

const refused = (
  code: (typeof ErrorCode)[keyof typeof ErrorCode],
  payload?: object,
) => new AppException(code as never, HttpStatus.CONFLICT, payload as never);

describe('VisitBooking', () => {
  const guest = {
    phone: '375291234567' as string | null,
    client: null as null | { id: string; firstName: string; lastName: string },
    isLinked: false,
    isBanned: false,
    visits: { brandId: 'brand', clientId: null, bookingIds: [] },
  };
  const TX = {};
  const db = { $transaction: vi.fn() };
  const places = { open: vi.fn(), phoneOf: vi.fn() };
  const guests = { of: vi.fn() };
  const drafts = {
    create: vi.fn(),
    findLive: vi.fn(),
    findLast: vi.fn(),
    setContent: vi.fn(),
    startConfirming: vi.fn(),
    setBooked: vi.fn(),
    drop: vi.fn(),
  };
  const freeTime = { find: vi.fn() };
  const performers = { find: vi.fn() };
  const services = { text: vi.fn(), performerKind: vi.fn() };
  const cards = { make: vi.fn() };
  const limits = { admit: vi.fn() };
  const commands = { draftPublic: vi.fn(), createPublic: vi.fn() };
  const visits = { find: vi.fn() };
  const chats = { expectName: vi.fn() };
  const phones = { touch: vi.fn(), guestOf: vi.fn() };
  const messages = {
    answer: vi.fn(),
    queue: vi.fn(),
    queueReplace: vi.fn(),
    deliver: vi.fn(),
  };
  const registry = { noteBooked: vi.fn(), booksInChat: vi.fn() };
  const guide = { invite: vi.fn() };
  const make = () =>
    new VisitBooking(
      testDb(db),
      places as never,
      guests as never,
      drafts as never,
      freeTime as never,
      performers as never,
      services as never,
      cards as never,
      limits as never,
      commands as never,
      visits as never,
      chats as never,
      phones as never,
      messages as never,
      registry as never,
      guide as never,
    );
  const draft = (over: object = {}) =>
    ({
      id: 'draft',
      locationId: 'loc',
      request: { visit: visit(), asks: null },
      total: MoneyUtils.decimal(45),
      idempotencyKey: 'key',
      ...over,
    }) as unknown as ClientBotDraft;
  // Money is written with a non-breaking space.
  const said = () =>
    JSON.stringify(messages.answer.mock.calls).replaceAll('\u00a0', ' ');

  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((act) => act(TX));
    places.open.mockResolvedValue([place()]);
    registry.booksInChat.mockResolvedValue(true);
    guests.of.mockResolvedValue(guest);
    drafts.create.mockResolvedValue({ id: 'draft' });
    drafts.startConfirming.mockResolvedValue(true);
    drafts.drop.mockResolvedValue(true);
    services.text.mockResolvedValue('Маникюр, 1 ч 30 мин.');
    services.performerKind.mockResolvedValue('PERSON');
    performers.find.mockResolvedValue({ id: 'olga', name: 'Ольга' });
    messages.queueReplace.mockImplementation((id: string) => id);
    commands.draftPublic.mockResolvedValue({
      total: '45.00',
      groupSessionId: null,
      items: [{ staffId: 'olga', staffKind: 'PERSON' }],
    });
    commands.createPublic.mockResolvedValue({ id: 'booking' });
    visits.find.mockResolvedValue(booking());
    freeTime.find.mockResolvedValue({
      date: '2027-01-02',
      hasMore: false,
      others: { earlier: null, next: [], later: null },
      times: [
        {
          time: '18:00',
          price: '45.00',
          staffIds: ['olga'],
          staffNames: ['Ольга'],
          session: null,
        },
      ],
    });
    cards.make.mockImplementation((_id, _place, _visit, _booking, who) =>
      card({ total: '50.00', oldTotal: who.oldTotal }),
    );
  });

  it('leads to the booking page from old buttons once the AI is over', async () => {
    registry.booksInChat.mockResolvedValue(false);
    const service = make();
    await service.prepare(step(), 'loc', visit());
    await service.offerTimesIn(step(), 'loc', visit(), {});
    await service.confirm(step(), draft());
    expect(guide.invite).toHaveBeenCalledTimes(3);
    expect(guide.invite).toHaveBeenCalledWith(step(), { locationId: 'loc' });
    expect(freeTime.find).not.toHaveBeenCalled();
    expect(commands.draftPublic).not.toHaveBeenCalled();
    expect(commands.createPublic).not.toHaveBeenCalled();
  });

  const isFreeAt = (...times: string[]) =>
    freeTime.find.mockResolvedValue({
      date: '2027-01-02',
      hasMore: false,
      others: { earlier: null, next: [], later: null },
      times: times.map((time) => ({
        time,
        price: '45.00',
        staffIds: ['olga'],
        staffNames: ['Ольга'],
        session: null,
      })),
    });

  it('asks for the phone first and keeps the visit', async () => {
    guests.of.mockResolvedValue({ ...guest, phone: null });
    isFreeAt('18:00', '18:30');
    await expect(make().prepare(step(), 'loc', visit())).resolves.toBe(
      DraftOutcome.PHONE,
    );
    expect(drafts.create).toHaveBeenCalledOnce();
    expect(commands.draftPublic).not.toHaveBeenCalled();
    expect(said()).toContain('Поделитесь номером');
  });

  it('offers other times before asking for the phone when nobody works then', async () => {
    guests.of.mockResolvedValue({ ...guest, phone: null });
    isFreeAt('12:00');
    await expect(make().prepare(step(), 'loc', visit())).resolves.toBe(
      DraftOutcome.TAKEN,
    );
    expect(drafts.create).not.toHaveBeenCalled();
    expect(said()).toContain('На это время записи нет');
    expect(said()).not.toContain('Поделитесь номером');
  });

  it('names the asked day when the free times are of another one', async () => {
    guests.of.mockResolvedValue({ ...guest, phone: null });
    isFreeAt('18:00');
    freeTime.find.mockResolvedValueOnce(null);
    await make().prepare(
      step(),
      'loc',
      visit({ startAt: '2027-01-01T18:00:00' }),
    );
    expect(said()).toContain('На это время 1 января 2027 записи нет');
    expect(said()).toContain('Суббота, 2 января');
  });

  it('asks for a name when the profile has none', async () => {
    const nameless = step();
    nameless.chat.name = '🌸';
    await make().prepare(nameless, 'loc', visit());
    expect(chats.expectName).toHaveBeenCalledWith('chat', 'draft');
  });

  it('shows the card and books nothing', async () => {
    await expect(make().prepare(step(), 'loc', visit())).resolves.toBe(
      DraftOutcome.SHOWN,
    );
    expect(commands.createPublic).not.toHaveBeenCalled();
    expect(said()).toContain('Проверьте запись');
  });

  it('tells a banned person only the phone', async () => {
    guests.of.mockResolvedValue({ ...guest, isBanned: true });
    await expect(make().prepare(step(), 'loc', visit())).resolves.toBe(
      DraftOutcome.REFUSED,
    );
    expect(drafts.create).not.toHaveBeenCalled();
    expect(said()).toContain('+375 17 200-00-00');
  });

  it('says that a closed location takes no bookings', async () => {
    places.open.mockResolvedValue([]);
    places.phoneOf.mockResolvedValue(null);
    await make().prepare(step(), 'loc', visit());
    expect(said()).toContain('Онлайн-запись сейчас закрыта');
  });

  it('names nobody to agree with when the page hides them', async () => {
    places.open.mockResolvedValue([place({ showStaff: false })]);
    await make().prepare(step(), 'loc', visit());
    expect(
      drafts.create.mock.calls[0][1].content.visit.preferredStaffIds,
    ).toEqual([]);
  });

  it('tells about the booking again for a card already confirmed', async () => {
    visits.find.mockResolvedValue(booking({ status: 'PENDING' }));
    await make().tellBooked(step({ instead: 'card' }), 'draft', 'booking');
    expect(messages.queueReplace).toHaveBeenCalledWith(
      'card',
      expect.objectContaining({ kind: 'BOOKING_REQUESTED' }),
    );
    expect(commands.createPublic).not.toHaveBeenCalled();
  });

  describe('offerTimes', () => {
    const asked = visit({ staffId: 'olga' });

    it('offers anyone when the master does not do the service any more', async () => {
      freeTime.find.mockRejectedValueOnce(
        refused(ErrorCode.BOOKING_STAFF_NOT_FOUND),
      );
      await expect(make().offerTimes(step(), place(), asked, {})).resolves.toBe(
        true,
      );
      expect(said()).toContain('Этот мастер сейчас не принимает');
      expect(freeTime.find).toHaveBeenCalledTimes(2);
    });

    it('tells about a removed service', async () => {
      freeTime.find.mockRejectedValue(
        refused(ErrorCode.BOOKING_SERVICE_NOT_FOUND),
      );
      await expect(
        make().offerTimes(step(), place(), visit(), {}),
      ).resolves.toBe(false);
      expect(said()).toContain('Этой услуги уже нет');
    });

    it('offers the nearest times when the asked ones are taken', async () => {
      freeTime.find.mockResolvedValueOnce(null);
      const wish = { from: '2027-01-02', only: true, after: 17 * 60 };
      await make().offerTimes(step(), place(), visit(), wish);
      expect(said()).toContain('На это время записи нет');
      expect(said()).toContain('Ближайшее свободное:');
      expect(said()).toContain('Суббота, 2 января');
    });

    it('lets choose another master when this one is busy to the end', async () => {
      freeTime.find.mockResolvedValue(null);
      await expect(make().offerTimes(step(), place(), asked, {})).resolves.toBe(
        false,
      );
      expect(said()).toContain('У этого мастера свободного времени нет.');
      expect(said()).toContain('"label":"Другой мастер"');
    });
  });

  describe('confirm', () => {
    it('books what was on the card, as the bot, and tells it once', async () => {
      await expect(
        make().confirm(step({ instead: 'card' }), draft()),
      ).resolves.toBeNull();
      const [locationId, dto, attribution, , context] =
        commands.createPublic.mock.calls[0];
      expect(locationId).toBe('loc');
      expect(dto).toMatchObject({
        idempotencyKey: 'key',
        expectedTotal: '45.00',
        phone: '375291234567',
        firstName: 'Анна',
      });
      expect(attribution).toMatchObject({
        channel: 'BOT',
        clientBotId: 'bot',
      });
      expect(context.trusted).toMatchObject({
        phone: '375291234567',
        clientId: null,
      });
      // Both or neither: a booked person is always told.
      expect(drafts.setBooked).toHaveBeenCalledWith('draft', 'booking');
      expect(messages.queueReplace).toHaveBeenCalledWith(
        'card',
        expect.objectContaining({ kind: 'BOOKING_BOOKED' }),
      );
      expect(messages.queue).not.toHaveBeenCalled();
      expect(messages.deliver).toHaveBeenCalledWith('card');
    });

    it('books nothing for a person banned after the card', async () => {
      guests.of.mockResolvedValue({ ...guest, isBanned: true });
      await make().confirm(step(), draft());
      expect(commands.createPublic).not.toHaveBeenCalled();
      expect(said()).toContain('Запишитесь, пожалуйста, по телефону');
    });

    it('shows the card again when others would do it', async () => {
      commands.createPublic.mockRejectedValue(
        refused(ErrorCode.BOOKING_STAFF_CHANGED),
      );
      commands.draftPublic.mockResolvedValue({
        total: '45.00',
        groupSessionId: null,
        items: [{ staffId: 'maria', staffKind: 'PERSON' }],
      });
      cards.make.mockImplementationOnce((_id, _place, _visit, _booking, who) =>
        card({ oldTotal: who.oldTotal }),
      );
      await make().confirm(step(), draft());
      expect(drafts.drop).toHaveBeenCalledWith('draft');
      expect(
        drafts.create.mock.calls[0][1].content.visit.preferredStaffIds,
      ).toEqual(['maria']);
      expect(said()).toContain('Проверьте запись ещё раз');
    });

    it('says that the service is gone', async () => {
      commands.createPublic.mockRejectedValue(
        refused(ErrorCode.BOOKING_SERVICE_NOT_FOUND),
      );
      await make().confirm(step(), draft());
      expect(said()).toContain('Этой услуги уже нет');
      expect(said()).not.toContain('Попробуйте ещё раз');
    });

    it('offers anyone when the master asked for is gone', async () => {
      const asked = visit({ staffId: 'olga' });
      commands.createPublic.mockRejectedValue(
        refused(ErrorCode.BOOKING_STAFF_NOT_FOUND),
      );
      performers.find.mockResolvedValue(null);
      await make().confirm(
        step(),
        draft({ request: { visit: asked, asks: null } }),
      );
      expect(said()).toContain('Этот мастер сейчас не принимает');
      expect(freeTime.find.mock.calls[0][1]).toMatchObject({ staffId: null });
    });

    it('books nothing in a test', async () => {
      await make().confirm(step({ isTest: true }), draft());
      expect(commands.createPublic).not.toHaveBeenCalled();
      expect(said()).toContain('Это проверка, запись не создана');
    });

    it('does nothing with a card put out', async () => {
      drafts.startConfirming.mockResolvedValue(false);
      await expect(make().confirm(step(), draft())).resolves.toBe(OLD_BUTTON);
      expect(commands.createPublic).not.toHaveBeenCalled();
    });

    it('asks again at a new price', async () => {
      commands.createPublic.mockRejectedValue(refused(ErrorCode.PRICE_CHANGED));
      await make().confirm(step(), draft());
      expect(said()).toContain('Было 45 BYN, сейчас 50 BYN.');
      expect(drafts.drop).toHaveBeenCalledWith('draft');
    });

    it('tells about the booking a parallel press has made', async () => {
      commands.createPublic.mockRejectedValueOnce(
        refused(ErrorCode.BOOKING_SLOT_UNAVAILABLE),
      );
      await make().confirm(step({ instead: 'card' }), draft());
      const [first, second] = commands.createPublic.mock.calls;
      expect(second[1]).toEqual(first[1]);
      expect(drafts.drop).not.toHaveBeenCalled();
      expect(messages.answer).not.toHaveBeenCalled();
      expect(messages.queueReplace).toHaveBeenCalledWith(
        'card',
        expect.objectContaining({ kind: 'BOOKING_BOOKED' }),
      );
    });

    it.each([ErrorCode.PRICE_CHANGED, ErrorCode.BOOKING_STAFF_CHANGED])(
      'makes one new card for two parallel presses: %o',
      async (code) => {
        commands.createPublic.mockRejectedValue(refused(code));
        drafts.drop.mockResolvedValueOnce(true).mockResolvedValue(false);
        await Promise.all([
          make().confirm(step({ instead: 'card' }), draft()),
          make().confirm(step({ instead: 'card' }), draft()),
        ]);
        expect(drafts.create).toHaveBeenCalledOnce();
        expect(messages.answer).toHaveBeenCalledOnce();
      },
    );

    it('offers other times when the time is taken', async () => {
      commands.createPublic.mockRejectedValue(
        refused(ErrorCode.BOOKING_SLOT_UNAVAILABLE),
      );
      await make().confirm(step(), draft());
      expect(freeTime.find.mock.calls[0][2]).toEqual({
        from: '2027-01-02',
        near: 18 * 60 + 30,
      });
      expect(said()).toContain('Это время уже заняли');
    });

    it('sends to the page over the limit', async () => {
      commands.createPublic.mockRejectedValue(
        refused(ErrorCode.CLIENT_BOT_VISIT_LIMIT, { limit: 'UPCOMING' }),
      );
      await make().confirm(step(), draft());
      expect(said()).toContain('У вас уже 5 будущих записей.');
    });

    it('lets the same card be tried again after a failure', async () => {
      commands.createPublic.mockRejectedValue(new Error('down'));
      await make().confirm(step(), draft());
      expect(said()).toContain('"do":"confirm","id":"draft"');
      expect(drafts.drop).not.toHaveBeenCalled();
    });

    it('asks for the phone again when it was forgotten', async () => {
      guests.of.mockResolvedValue({ ...guest, phone: null });
      isFreeAt('18:30');
      await make().confirm(step(), draft());
      expect(commands.createPublic).not.toHaveBeenCalled();
      expect(said()).toContain('Поделитесь номером');
    });
  });

  it('takes the text as a name only when it is one', async () => {
    const asked = step();
    asked.chat.namesDraftId = 'draft';
    drafts.findLive.mockResolvedValue(
      draft({ request: { visit: visit(), asks: 'forWhom' } }),
    );
    await expect(make().takeText(asked, 'а сколько стоит?')).resolves.toBe(
      false,
    );
    await expect(make().takeText(asked, 'дочь Маша')).resolves.toBe(true);
    expect(cards.make.mock.calls[0][2]).toMatchObject({ forWhom: 'дочь Маша' });
  });
});
