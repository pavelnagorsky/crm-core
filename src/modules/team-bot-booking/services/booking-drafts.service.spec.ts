import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { personWith } from '../../team-bot/testing/team-bot-person.js';
import { DraftRowsFake } from '../testing/draft-rows.fake.js';
import { BookingDraftViews } from './booking-draft-views.service.js';
import { BookingDrafts } from './booking-drafts.service.js';
import { DraftAnswers } from './draft-answers.service.js';
import { DraftChecks } from './draft-checks.service.js';
import { DraftClients } from './draft-clients.service.js';
import { DraftServiceChoice } from './draft-service-choice.service.js';
import { DraftTimes } from './draft-times.service.js';
import { DraftVisits } from './draft-visits.service.js';

/** 12:41 in Minsk. */
const NOW = new Date('2026-12-04T09:41:00Z');
const uuid = (tail: number) =>
  `00000000-0000-4000-8000-${String(tail).padStart(12, '0')}`;
const [LOCATION, MANICURE, PEDICURE, SOLARIUM] = [1, 2, 3, 4].map(uuid);
const [OLGA, INNA, ANNA] = [11, 12, 21].map(uuid);
const token = personWith(Claim.BOOKING);

const service = (id: string, title: string, minutes: number) => ({
  id,
  title,
  categoryId: null,
  kind: 'INDIVIDUAL',
  performerKind: 'PERSON',
  durationMode: 'FIXED',
  durationMinutes: minutes,
});
const performer = (id: string, name: string, ...ids: string[]) => ({
  id,
  name,
  staffServices: ids.map((serviceId) => ({ serviceId })),
});
const anna = { id: ANNA, firstName: 'Анна', lastName: 'Ковалёва' };
const taken = () =>
  new AppException(ErrorCode.BOOKING_SLOT_UNAVAILABLE, HttpStatus.CONFLICT);

function setup({ ownStaffId }: { ownStaffId?: string } = {}) {
  const rows = new DraftRowsFake();
  const calendar = {
    getManualAvailableSlots: vi.fn(async () => [
      { date: '2026-12-04', slots: [{ time: '10:00' }, { time: '16:00' }] },
      {
        date: '2026-12-05',
        slots: ['11:00', '14:00', '15:30'].map((time) => ({ time })),
      },
    ]),
  };
  const commands = {
    draftManual: vi.fn(async (_location: string, dto: { items: object[] }) => ({
      client: { id: ANNA, bannedAt: null },
      endAt: new Date('2026-12-05T12:30:00Z'),
      items: dto.items.map(() => ({
        staffId: OLGA,
        staffName: 'Ольга',
        serviceTitle: 'Маникюр',
        chargedPrice: new Prisma.Decimal(45),
      })),
      total: '45.00',
    })),
    createManualOutcome: vi.fn(async () => ({
      booking: { id: 'booking' },
      created: true,
    })),
    madeWithKey: vi.fn(async (): Promise<string | null> => null),
  };
  const search = {
    countSearch: vi.fn(),
    find: vi.fn(
      async (): Promise<{ clients: object[]; totalClients: number }> => ({
        clients: [],
        totalClients: 0,
      }),
    ),
  };
  const clients = {
    findForBooking: vi.fn(async (_brand: string, id: string) =>
      id === ANNA ? anna : null,
    ),
    findByPhoneForBooking: vi.fn(
      async (_brand: string, phone: string): Promise<object | null> =>
        phone === '+375291234567' ? anna : null,
    ),
  };
  const history = {
    clientSummary: vi.fn(async () => ({
      lastLocationVisit: null as object | null,
    })),
    popularServices: async () => [],
  };
  const visits = new DraftVisits(
    {
      findByIdInLocation: async () => ({
        id: 'b0',
        clientId: ANNA,
        bundleId: null,
        groupSessionId: null,
        startAt: NOW,
        items: [{ serviceId: PEDICURE, staffId: INNA }],
      }),
    } as never,
    { canRead: async () => true } as never,
    history as never,
  );
  const draftClients = new DraftClients(clients as never, search as never);
  const choice = new DraftServiceChoice(history as never, visits);
  const times = new DraftTimes(calendar as never);
  const checks = new DraftChecks(
    commands as never,
    { expectedNotice: async () => ({ channel: 'SMS', email: false }) } as never,
    { phone: async () => ({ text: '···-45-67', whole: false }) } as never,
    { reach: async () => ({}) } as never,
  );
  const context = {
    token,
    now: NOW,
    linkId: 'link',
    today: '2026-12-04',
    ownStaffId,
    location: {
      id: LOCATION,
      brandId: 'brand',
      name: 'Центр',
      timezone: 'Europe/Minsk',
      currency: 'BYN',
    },
    catalog: {
      services: [
        service(MANICURE, 'Маникюр', 90),
        service(PEDICURE, 'Педикюр', 60),
        {
          ...service(SOLARIUM, 'Солярий', 30),
          durationMode: 'RANGE',
          durationMinMinutes: 30,
          durationMaxMinutes: 120,
          durationStepMinutes: 30,
        },
      ],
      categories: [],
      staff: [
        performer(OLGA, 'Ольга', MANICURE, SOLARIUM),
        performer(INNA, 'Инна', MANICURE, PEDICURE),
      ],
    },
  };
  const drafts = new BookingDrafts(
    rows as never,
    { load: async () => context } as never,
    new BookingDraftViews(rows as never, draftClients, choice, times, checks),
    new DraftAnswers(clients as never, draftClients, choice, times, visits),
    checks,
    visits,
  );
  return {
    rows,
    commands,
    search,
    history,
    calendar,
    context,
    open: (dto: object = {}) =>
      drafts.open({ locationId: LOCATION, ...dto }, token, NOW),
    press: (dto: object) => drafts.change('draft', dto, token, NOW),
    type: (text: string, date: object = {}) =>
      drafts.typed({ text, ...date }, token, NOW),
    save: (version: number) => drafts.save('draft', version, token, NOW),
    drop: () => drafts.dropCurrent(token, NOW),
    dropPressed: () => drafts.drop('draft', token),
  };
}

const AT_TWO = { day: '2026-12-05', time: '14:00' };

async function checked(options?: { ownStaffId?: string }) {
  const bot = setup(options);
  await bot.open({ clientId: ANNA });
  await bot.press({ serviceId: MANICURE });
  return { ...bot, view: await bot.press(AT_TWO) };
}

describe('BookingDrafts', () => {
  it('asks the client, the service and the time, shows the check and books it', async () => {
    const { open, press, type, save, commands } = setup();
    await expect(open()).resolves.toMatchObject({
      step: 'CLIENT',
      clients: { awaits: 'ANY' },
    });
    await expect(type('29 123-45-67')).resolves.toMatchObject({
      step: 'SERVICE',
      client: { id: ANNA, name: 'Анна Ковалёва', isNew: false },
      catalog: { categories: [], services: { length: 3 } },
    });
    await expect(type('маникюр')).resolves.toMatchObject({
      step: 'TIME',
      services: [{ title: 'Маникюр' }],
      // 10:00 of today has passed.
      times: { day: '2026-12-04', times: ['16:00'], canChooseStaff: true },
    });
    const check = await press(AT_TWO);
    expect(check).toMatchObject({
      step: 'CHECK',
      notice: null,
      check: { endTime: '15:30', total: '45,00\u00a0BYN', clientHears: 'SMS' },
    });
    await expect(save(check.version)).resolves.toMatchObject({
      step: 'DONE',
      bookingId: 'booking',
    });
    expect(commands.createManualOutcome).toHaveBeenCalledWith(
      LOCATION,
      expect.objectContaining({
        clientId: ANNA,
        startAt: '2026-12-05T14:00:00',
        preferredStaffIds: [OLGA],
        expectedTotal: '45.00',
      }),
      expect.anything(),
      { ownStaffId: undefined, canOverridePrice: false, canAdjustStock: false },
    );
    await expect(save(check.version)).resolves.toMatchObject({ step: 'DONE' });
    await expect(press({ step: 'TIME' })).resolves.toMatchObject({
      step: 'DONE',
    });
    expect(commands.createManualOutcome).toHaveBeenCalledTimes(1);
  });

  describe('a client', () => {
    it('a new number asks for the name, then goes on', async () => {
      const { open, type } = setup();
      await open();
      await expect(type('29 765-43-21')).resolves.toMatchObject({
        step: 'CLIENT',
        clients: { awaits: 'NAME', typedPhone: '+375 29 765-43-21' },
      });
      await expect(type('Оля')).resolves.toMatchObject({
        step: 'SERVICE',
        client: { id: null, name: 'Оля', isNew: true },
      });
    });

    it('a name finds clients and offers a new one with it', async () => {
      const { open, type, press, search } = setup();
      await open();
      search.find.mockResolvedValue({
        clients: [{ id: ANNA }],
        totalClients: 1,
      });
      await expect(type('Оля')).resolves.toMatchObject({
        clients: { awaits: 'ANY', typedName: 'Оля', found: [{ id: ANNA }] },
      });
      await expect(press({ newClient: true })).resolves.toMatchObject({
        clients: { awaits: 'PHONE', typedName: 'Оля' },
      });
      await expect(type('29 765-43-21')).resolves.toMatchObject({
        step: 'SERVICE',
        client: { name: 'Оля', isNew: true },
      });
    });

    it('a name nobody has is of a new client at once', async () => {
      const { open, type } = setup();
      await open();
      await expect(type('Оля')).resolves.toMatchObject({
        notice: 'NOT_FOUND',
        clients: { awaits: 'PHONE', typedName: 'Оля' },
      });
    });

    it('a number of a client with another name is told on the check', async () => {
      const { open, type, press } = setup();
      await open();
      await type('Оля 29 123-45-67');
      await press({ serviceId: MANICURE });
      await expect(press(AT_TWO)).resolves.toMatchObject({
        client: { name: 'Анна Ковалёва' },
        check: { typedName: 'Оля', phone: { whole: false } },
      });
    });

    it('a date is not a name: it is kept for its step', async () => {
      const { open, type, press } = setup();
      await open();
      await expect(type('завтра в 14', AT_TWO)).resolves.toMatchObject({
        step: 'CLIENT',
        ...AT_TWO,
      });
      await press({ anonymous: true });
      await expect(press({ serviceId: MANICURE })).resolves.toMatchObject({
        step: 'CHECK',
        client: { id: null, name: null },
      });
    });

    it.each(['кто завтра работает?', 'Запиши Анну на завтра', 'да'])(
      '«%s» is not understood and not kept as a name',
      async (text) => {
        const { open, type } = setup();
        await open();
        await expect(type(text)).resolves.toMatchObject({
          step: 'CLIENT',
          notice: 'NOT_UNDERSTOOD',
          clients: { typedName: null },
        });
      },
    );

    it('the name looked for goes with the number typed after it', async () => {
      const { open, type, search } = setup();
      await open();
      search.find.mockResolvedValueOnce({
        clients: [{ id: ANNA }],
        totalClients: 1,
      });
      await type('Оля');
      await expect(type('29 765-43-21')).resolves.toMatchObject({
        step: 'SERVICE',
        client: { name: 'Оля', isNew: true },
      });
    });

    it('another number on the reopened step does not keep the previous name', async () => {
      const { open, press, type } = setup();
      await open();
      await type('Оля 29 765-43-21');
      await press({ step: 'CLIENT' });
      await expect(type('29 765-43-22')).resolves.toMatchObject({
        step: 'CLIENT',
        client: null,
        clients: { awaits: 'NAME', typedName: null },
      });
    });
  });

  it('the service first, the client last', async () => {
    const { open, press } = setup();
    await open();
    await expect(press({ serviceFirst: true })).resolves.toMatchObject({
      step: 'SERVICE',
    });
    await press({ serviceId: MANICURE });
    await expect(press(AT_TWO)).resolves.toMatchObject({ step: 'CLIENT' });
    await expect(press({ clientId: ANNA })).resolves.toMatchObject({
      step: 'CHECK',
    });
  });

  it('«Записать ещё раз» goes straight to the time of the same master', async () => {
    const { open } = setup();
    await expect(open({ bookingId: uuid(99) })).resolves.toMatchObject({
      step: 'TIME',
      client: { id: ANNA },
      services: [{ id: PEDICURE }],
      staff: { id: INNA },
      times: { canChooseStaff: false },
    });
  });

  it('a free window shows only the times the visit ends in it', async () => {
    const { open, press } = setup();
    const from = { clientId: ANNA, staffId: OLGA, day: '2026-12-05' };
    await open({ ...from, from: '13:00', to: '16:00' });
    await expect(press({ serviceId: MANICURE })).resolves.toMatchObject({
      notice: null,
      staff: { id: OLGA },
      times: { times: ['14:00'], inWindow: true },
    });
    await expect(press({ step: 'TIME' })).resolves.toMatchObject({
      times: { times: ['11:00', '14:00', '15:30'], inWindow: false },
    });
    await open({ ...from, from: '14:00', to: '15:00' });
    await expect(press({ serviceId: MANICURE })).resolves.toMatchObject({
      notice: 'TOO_LONG',
      times: { times: { length: 3 }, inWindow: false },
    });
  });

  it('an hourly service asks for the length', async () => {
    const { open, press, type, calendar } = setup();
    await open({ clientId: ANNA });
    await expect(press({ serviceId: SOLARIUM })).resolves.toMatchObject({
      step: 'DURATION',
      durations: [30, 60, 90, 120],
    });
    await expect(type('45 мин')).resolves.toMatchObject({
      step: 'DURATION',
      notice: 'NOT_UNDERSTOOD',
    });
    // The bot has read an hour of the day in it.
    await expect(type('1,5 часа', { time: '13:00' })).resolves.toMatchObject({
      step: 'TIME',
    });
    expect(calendar.getManualAvailableSlots).toHaveBeenLastCalledWith(
      LOCATION,
      expect.objectContaining({
        durations: [{ serviceId: SOLARIUM, minutes: 90 }],
      }),
    );
  });

  it('the check adds a service somebody does with the first one', async () => {
    const { press, view, commands } = await checked();
    expect(view).toMatchObject({
      check: { canAddService: true, canChooseStaff: true },
    });
    await expect(press({ step: 'ADD_SERVICE' })).resolves.toMatchObject({
      step: 'ADD_SERVICE',
      catalog: { services: [{ id: PEDICURE }, { id: SOLARIUM }] },
    });
    commands.draftManual.mockRejectedValueOnce(taken());
    await expect(press({ serviceId: PEDICURE })).resolves.toMatchObject({
      step: 'TIME',
      notice: 'NO_FIT',
      services: [{ id: MANICURE }, { id: PEDICURE }],
      times: { day: '2026-12-05' },
    });
  });

  it('the check goes back without an answer', async () => {
    const { press } = await checked();
    await press({ step: 'SERVICE' });
    await expect(press({ step: 'CHECK' })).resolves.toMatchObject({
      step: 'CHECK',
      ...AT_TWO,
    });
  });

  it('another day is only looked at, the chosen time stays', async () => {
    const { press, type } = await checked();
    await press({ step: 'TIME' });
    await expect(press({ day: '2026-12-04' })).resolves.toMatchObject({
      step: 'TIME',
      ...AT_TWO,
      times: { day: '2026-12-04', times: ['16:00'] },
    });
    // The typed time is of the day on the screen.
    await expect(type('в 16', { time: '16:00' })).resolves.toMatchObject({
      step: 'CHECK',
      day: '2026-12-04',
      time: '16:00',
    });
    await type('завтра', { day: '2026-12-05' });
    await expect(press({ step: 'CHECK' })).resolves.toMatchObject({
      step: 'CHECK',
      day: '2026-12-04',
      time: '16:00',
    });
  });

  it('a typed time that is not free is not called taken', async () => {
    const { type, commands } = await checked();
    commands.draftManual.mockRejectedValueOnce(taken());
    await expect(type('в 12', { time: '12:00' })).resolves.toMatchObject({
      step: 'TIME',
      notice: 'NOT_FREE',
    });
  });

  it('a long list without categories opens as one list', async () => {
    const { open, context, type } = setup();
    const many = Array.from({ length: 14 }, (_, index) =>
      service(uuid(40 + index), `Стрижка ${index}`, 30),
    );
    context.catalog.services = many;
    context.catalog.staff = [
      performer(OLGA, 'Ольга', ...many.map(({ id }) => id)),
    ];
    await expect(open({ clientId: ANNA })).resolves.toMatchObject({
      catalog: {
        categories: [{ id: 'none', name: 'Все услуги' }],
        services: [],
        totalFound: null,
      },
    });
    await expect(type('стрижка')).resolves.toMatchObject({
      catalog: { services: { length: 10 }, totalFound: 14 },
    });
  });

  it('«Не записывать» of a booked one tells the booking', async () => {
    const { view, save, dropPressed } = await checked();
    await save(view.version);
    await expect(dropPressed()).resolves.toMatchObject({
      bookingId: 'booking',
    });
  });

  it('a taken time, another price or master books nothing', async () => {
    const { view, save, commands, press } = await checked();
    commands.createManualOutcome.mockRejectedValueOnce(
      new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT),
    );
    await expect(save(view.version)).resolves.toMatchObject({
      step: 'CHECK',
      notice: 'PRICE',
    });
    commands.createManualOutcome.mockRejectedValueOnce(taken());
    await expect(save(view.version)).resolves.toMatchObject({
      step: 'TIME',
      notice: 'TAKEN',
      client: { id: ANNA },
      services: [{ id: MANICURE }],
    });
    await press(AT_TWO);
    commands.createManualOutcome.mockClear();
    await expect(save(view.version)).resolves.toMatchObject({ step: 'CHECK' });
    expect(commands.createManualOutcome).not.toHaveBeenCalled();
  });

  it('a service that is gone since the check is not left out of the booking', async () => {
    const { press, save, commands, context } = await checked();
    await press({ step: 'ADD_SERVICE' });
    const { version } = await press({ serviceId: SOLARIUM });
    context.catalog.services.pop();
    await expect(save(version)).resolves.toMatchObject({
      step: 'SERVICE',
      notice: 'SERVICE_GONE',
    });
    expect(commands.createManualOutcome).not.toHaveBeenCalled();
  });

  it('a booking made by a parallel press is not called taken', async () => {
    const { view, save, commands } = await checked();
    commands.createManualOutcome.mockRejectedValueOnce(taken());
    commands.madeWithKey.mockResolvedValueOnce('booking');
    await expect(save(view.version)).resolves.toMatchObject({
      step: 'DONE',
      bookingId: 'booking',
    });
  });

  it('a name looked for instead of the client leaves the client', async () => {
    const { press, type, search } = await checked();
    await press({ step: 'CLIENT' });
    search.find.mockResolvedValueOnce({
      clients: [{ id: ANNA }],
      totalClients: 1,
    });
    await expect(type('Оля')).resolves.toMatchObject({
      step: 'CLIENT',
      clients: { typedName: 'Оля' },
    });
    await expect(press({ step: 'CHECK' })).resolves.toMatchObject({
      step: 'CHECK',
      client: { id: ANNA },
      check: { typedName: null },
    });
  });

  it('another error of the booking is given as it is', async () => {
    const { view, save, commands } = await checked();
    commands.createManualOutcome.mockRejectedValueOnce(
      new AppException(
        ErrorCode.BOOKING_CLIENT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      ),
    );
    await expect(save(view.version)).rejects.toMatchObject({
      errorCode: 'BOOKING_CLIENT_NOT_FOUND',
    });
  });

  it('what is gone since is asked again', async () => {
    const { press, context, rows } = await checked();
    context.catalog.staff[0].staffServices = [];
    rows.row!.staffId = OLGA;
    await expect(press({ step: 'CHECK' })).resolves.toMatchObject({
      step: 'CHECK',
      notice: 'STAFF_GONE',
      staff: null,
    });
    context.now = new Date('2026-12-05T11:30:00Z');
    await expect(press({ step: 'CHECK' })).resolves.toMatchObject({
      step: 'TIME',
      notice: 'PAST',
    });
    context.catalog.services.shift();
    await expect(press({ step: 'CHECK' })).resolves.toMatchObject({
      step: 'SERVICE',
      notice: 'SERVICE_GONE',
    });
  });

  it('«Как в прошлый раз» is only of the visits with the same master', async () => {
    const visit = (staffId: string) => ({
      lastLocationVisit: {
        booking: {
          bundleId: null,
          groupSessionId: null,
          startAt: NOW,
          items: [{ serviceId: MANICURE, staffId }],
        },
      },
    });
    const { open, history } = setup({ ownStaffId: INNA });
    history.clientSummary.mockResolvedValue(visit(OLGA));
    await expect(open({ clientId: ANNA })).resolves.toMatchObject({
      catalog: { lastVisit: null },
    });
    history.clientSummary.mockResolvedValue(visit(INNA));
    await expect(open({ clientId: ANNA })).resolves.toMatchObject({
      catalog: { lastVisit: { staff: 'Инна' } },
    });
  });

  it('with the right to own bookings the master is always they', async () => {
    const { view, press, commands } = await checked({ ownStaffId: INNA });
    expect(view).toMatchObject({
      staff: { id: INNA },
      check: { canChooseStaff: false },
    });
    expect(commands.draftManual).toHaveBeenLastCalledWith(
      LOCATION,
      expect.objectContaining({
        items: [expect.objectContaining({ staffId: INNA })],
      }),
      expect.anything(),
      expect.objectContaining({ ownStaffId: INNA }),
    );
    await expect(press({ staffId: OLGA })).resolves.toMatchObject({
      staff: { id: INNA },
    });
  });

  it('exactly one answer; a dropped draft is gone', async () => {
    const { press, drop, type } = await checked();
    await expect(press({})).rejects.toMatchObject({ status: 400 });
    await expect(
      press({ anonymous: true, serviceFirst: true }),
    ).rejects.toMatchObject({ status: 400 });
    await drop();
    await expect(press({ anonymous: true })).rejects.toMatchObject({
      errorCode: 'BOOKING_DRAFT_GONE',
    });
    await expect(type('Оля')).rejects.toMatchObject({
      errorCode: 'BOOKING_DRAFT_GONE',
    });
  });
});
