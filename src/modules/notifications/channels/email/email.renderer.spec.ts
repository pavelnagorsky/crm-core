import { ConfigService } from '@nestjs/config';
import Handlebars from 'handlebars';
import { EmailRenderer } from './email.renderer.js';
import { EmailTemplate } from '../../enums/email-template.enum.js';

describe('EmailRenderer', () => {
  const renderer = new EmailRenderer(
    new ConfigService({
      app: { locale: 'ru' },
      frontend: { domain: 'https://klendo.by' },
    }),
  );
  const visit = {
    brandName: 'Салон',
    recipientFirstName: 'Ольга',
    clientName: 'Анна Иванова',
    clientPhone: '+375291112233',
    serviceTitle: 'Стрижка',
    performers: [{ label: 'Мастер', names: 'Мария' }],
    personNames: 'Мария',
    startAt: new Date('2026-11-14T12:00:00Z'),
    endAt: new Date('2026-11-14T13:00:00Z'),
    timezone: 'Europe/Minsk',
    previousStartAt: null,
    cancellationReason: null,
    bookingUrl: 'https://app.example.test/app/locations/loc/bookings/b1',
  };

  beforeAll(() => renderer.onModuleInit());
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-13T09:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('names the event and the visit in the subject of a staff email', () => {
    const email = renderer.render(EmailTemplate.STAFF_BOOKING_EVENT, {
      ...visit,
      variant: 'REQUESTED',
    });
    expect(email.subject).toBe('Новая заявка на сб, 14 ноября в 15:00');
    expect(email.html).toContain('>Новая заявка на запись</h1>');
    expect(email.html).toContain('+375291112233');
    expect(email.html).toContain(`href="${visit.bookingUrl}"`);
    expect(email.html).toContain('Суббота, 14 ноября');
    expect(email.html).toContain('15:00 - 16:00');
  });

  it.each(['CREATED_IN_BOT', 'REQUESTED_IN_BOT'])(
    'tells that the booking came from the bot: %s',
    (variant) => {
      const email = renderer.render(EmailTemplate.STAFF_BOOKING_EVENT, {
        ...visit,
        variant,
      });
      expect(email.subject).toContain('сб, 14 ноября в 15:00');
      expect(email.html).toContain('Telegram');
    },
  );

  it('gives the inbox a preview line of its own, not the heading again', () => {
    const preview = (html: string) =>
      /mso-hide: all;">(.*?)&#847;/.exec(html)?.[1];
    const invitation = renderer.render(EmailTemplate.ACCESS_INVITATION, {
      brandName: 'Салон <Лето>',
      invitationLink: 'https://example.test/i',
    });
    expect(preview(invitation.html)).toBe(
      'Вас приглашают в Салон &lt;Лето&gt; в Klendo.',
    );
    const staff = renderer.render(EmailTemplate.STAFF_BOOKING_EVENT, {
      ...visit,
      variant: 'CANCELLED_BY_CLIENT',
    });
    expect(preview(staff.html)).toBe('Время освободилось.');
  });

  it('names the connected Telegram, escaped, and leads to the notifications', () => {
    const email = renderer.render(EmailTemplate.TELEGRAM_CONNECTED, {
      account: '<b>Ольга</b> (@olga)',
      actionLink: 'https://klendo.by/app',
    });
    expect(email.subject).toBe('Подключён Telegram');
    expect(email.senderName).toBe('Klendo');
    expect(email.html).toContain('&lt;b&gt;Ольга&lt;/b&gt; (@olga)');
    expect(email.html).toContain('href="https://klendo.by/app"');
  });

  describe('the weekly summary', () => {
    const week = {
      brandName: 'STUDIO 12',
      periodLabel: '14-20 декабря',
      locationName: null,
      locationCount: 1,
      revenues: [
        {
          amount: '4 280,00 BYN',
          change: { direction: 'MORE', percent: 12 },
          avgCheck: '49,77 BYN',
        },
      ],
      visits: 86,
      visitsChange: '+9',
      visitsGrew: true,
      load: 0,
      newClients: 14,
      cancelled: 5,
      noShow: 0,
      staffTitle: 'Мастера',
      staff: [{ name: 'Ольга', revenue: '1 640,00 BYN' }],
      moreStaff: 0,
      locations: [],
      aheadBookings: 52,
      aheadLoad: 41,
      analyticsUrl: 'https://klendo.by/app/locations/center/analytics',
      settingsUrl:
        'https://klendo.by/app/locations/center/notifications?tab=mine',
    };
    const text = (html: string) =>
      html
        .slice(html.indexOf('<h1'))
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ');

    it('one location: zeros are shown, the button leads to the analytics', () => {
      const email = renderer.render(EmailTemplate.STAFF_WEEK_SUMMARY, week);
      expect(email.subject).toBe('Итоги недели, 14-20 декабря · STUDIO 12');
      expect(email.senderName).toBe('Klendo');
      const body = text(email.html);
      expect(body).toContain('На 12% больше, чем неделей раньше');
      expect(body).toContain('Визиты +9 86');
      expect(body).toContain('Загрузка 0%');
      expect(body).toContain('Неявки 0');
      expect(body).toContain('Мастера Ольга 1 640,00 BYN');
      expect(body).toContain('52 записи · загрузка 41%');
      expect(body).toContain('Открыть аналитику');
      expect(body).not.toMatch(/undefined|null|Филиалы/);
      expect(email.html).toContain('Выручка 4 280,00 BYN, визиты: 86');
    });

    it('several locations: a link for each and no button', () => {
      const email = renderer.render(EmailTemplate.STAFF_WEEK_SUMMARY, {
        ...week,
        locationCount: 2,
        load: null,
        staff: [],
        analyticsUrl: null,
        revenues: [{ ...week.revenues[0], change: null }],
        locations: [
          {
            name: 'Центр',
            url: 'https://k.by/c',
            revenue: '10,00 BYN',
            visits: 1,
            load: 64,
          },
          {
            name: 'Север',
            url: 'https://k.by/n',
            revenue: '0,00 BYN',
            visits: 0,
            load: null,
          },
        ],
      });
      const body = text(email.html);
      expect(body).toContain('14-20 декабря, 2 филиала');
      expect(body).toContain('Центр 1 визит · 64% 10,00 BYN');
      expect(body).toContain('Север 0 визитов 0,00 BYN');
      expect(body).not.toContain('неделей раньше');
      expect(body).not.toContain('Открыть аналитику');
      expect(email.html).toContain('href="https://k.by/n"');
    });
  });

  it('shows the old time of a move and the year of a visit next year', () => {
    const email = renderer.render(EmailTemplate.STAFF_BOOKING_EVENT, {
      ...visit,
      variant: 'RESCHEDULED_BY_CLIENT',
      startAt: new Date('2027-01-05T12:00:00Z'),
      endAt: new Date('2027-01-05T13:00:00Z'),
      previousStartAt: visit.startAt,
    });
    expect(email.subject).toContain('Клиент перенёс запись на');
    expect(email.html).toContain('<s>суббота, 14 ноября в 15:00</s>');
    expect(email.html).toContain('2027');
  });

  it('greets without a name when the recipient has none', () => {
    const email = renderer.render(EmailTemplate.STAFF_BOOKING_EVENT, {
      ...visit,
      variant: 'CANCELLED_BY_CLIENT',
      recipientFirstName: null,
    });
    expect(email.html).toContain('Здравствуйте!');
  });

  it('names the rating of a review and strikes the time of a booking taken off the master', () => {
    const review = renderer.render(EmailTemplate.STAFF_BOOKING_EVENT, {
      ...visit,
      variant: 'REVIEW',
      rating: 4,
    });
    expect(review.subject).toBe('Новый отзыв: 4 из 5');
    const unassigned = renderer.render(EmailTemplate.STAFF_BOOKING_EVENT, {
      ...visit,
      variant: 'UNASSIGNED',
      struck: true,
      locationName: 'Центр',
    });
    expect(unassigned.html).toContain('line-through;">15:00 - 16:00');
    expect(unassigned.html).toContain('Центр');
  });

  it('tells the team what a client of the bot wrote, without markup of the client', () => {
    const email = renderer.render(EmailTemplate.STAFF_CLIENT_WAITING, {
      brandName: 'STUDIO 12',
      recipientFirstName: 'Ирина',
      locationId: 'loc',
      locationName: 'Центр',
      clientName: 'Анна',
      messageText: 'Можно <b>с собакой</b>?',
      dialogUrl:
        'https://app.example.test/app/locations/loc/client-dialogs?chat=chat',
    });
    expect(email.subject).toBe('Клиент ждёт ответа');
    expect(email.html).toContain('Можно &lt;b&gt;с собакой&lt;/b&gt;?');
    expect(email.html).toContain('client-dialogs?chat');
  });

  it('tells the managers which SMS service stopped and why, with a link to its settings', () => {
    const email = renderer.render(EmailTemplate.STAFF_SMS_SERVICE_FAILED, {
      brandName: 'Салон',
      recipientFirstName: 'Ирина',
      locationId: 'loc',
      locationName: 'Центр',
      providerName: 'RocketSMS',
      error: 'NO_MONEY',
      settingsUrl: 'https://app.example.test/app/locations/loc/notifications',
    });
    expect(email.subject).toBe('SMS-сервис не работает');
    expect(email.html).toContain('SMS клиентам не уходят');
    expect(email.html).toContain('RocketSMS');
    expect(email.html).toContain('На балансе нет денег');
    expect(email.html).toContain('Центр');
    expect(email.html).toContain(
      'href="https://app.example.test/app/locations/loc/notifications"',
    );
  });

  it('lists the products that fell to their minimum, with a link to the stock', () => {
    const stockUrl =
      'https://app.example.test/app/locations/loc/inventory?stock=low';
    const one = renderer.render(EmailTemplate.STAFF_LOW_STOCK, {
      brandName: 'Салон',
      recipientFirstName: 'Ирина',
      locationId: 'loc',
      locationName: null,
      variant: 'ONE',
      productName: 'Шампунь',
      products: [
        {
          name: 'Шампунь',
          unit: 'PIECE',
          quantityOnHand: '2',
          reorderLevel: '5',
        },
      ],
      moreCount: 0,
      stockUrl,
    });
    expect(one.subject).toBe('Заканчивается Шампунь');
    expect(one.html).toContain('осталось 2 шт · минимум 5');
    // Handlebars escapes «=», the browser reads the entity back.
    expect(one.html).toContain(
      'href="https://app.example.test/app/locations/loc/inventory?stock&#x3D;low"',
    );

    const many = renderer.render(EmailTemplate.STAFF_LOW_STOCK, {
      brandName: 'Салон',
      recipientFirstName: 'Ирина',
      locationId: 'loc',
      locationName: 'Центр',
      variant: 'MANY',
      productName: 'Маска',
      products: [
        {
          name: 'Маска',
          unit: 'MILLILITER',
          quantityOnHand: '150',
          reorderLevel: '200',
        },
      ],
      moreCount: 3,
      stockUrl,
    });
    expect(many.subject).toBe('Заканчиваются товары на складе');
    expect(many.html).toContain('осталось 150 мл');
    expect(many.html).toContain('И ещё товаров: 3');
    expect(many.html).toContain('Центр');
  });

  describe('staff summary emails', () => {
    const staff = {
      brandName: 'Салон',
      recipientFirstName: 'Ирина',
      locationId: 'loc',
      locationName: null,
    };
    const text = (html: string) =>
      html
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    it('unanswered requests: the count and the day in the subject, the clients and the calendar', () => {
      const many = renderer.render(EmailTemplate.STAFF_REQUESTS_UNANSWERED, {
        ...staff,
        locationName: 'Центр',
        variant: 'MANY',
        count: 3,
        dayLabel: '4 дек',
        clientNames: 'Анна К., Олег П.',
        moreCount: 1,
        calendarUrl:
          'https://klendo.by/app/locations/loc/calendar?date=2026-12-04',
      });
      expect(many.subject).toBe('Заявки без ответа: 3 за 4 дек');
      expect(text(many.html)).toContain(
        'Клиенты записались, но им никто не ответил, а время визита уже прошло. Позвоните им и предложите другое время.',
      );
      expect(text(many.html)).toContain('Филиал: Центр');
      expect(text(many.html)).toContain('День: 4 дек');
      expect(text(many.html)).toContain('Клиенты: Анна К., Олег П. и ещё 1');
      expect(text(many.html)).toContain('Открыть календарь');
      const one = renderer.render(EmailTemplate.STAFF_REQUESTS_UNANSWERED, {
        ...staff,
        variant: 'ONE',
        count: 1,
        dayLabel: '4 дек',
        clientNames: '',
        moreCount: 0,
        calendarUrl:
          'https://klendo.by/app/locations/loc/calendar?date=2026-12-04',
      });
      expect(one.subject).toBe('Заявка без ответа: 4 дек');
      expect(text(one.html)).toContain(
        'Клиент записался, но ему никто не ответил, а время визита уже прошло. Позвоните ему и предложите другое время.',
      );
      expect(text(one.html)).not.toContain('Клиент:');
      const named = renderer.render(EmailTemplate.STAFF_REQUESTS_UNANSWERED, {
        ...staff,
        variant: 'ONE',
        count: 1,
        dayLabel: '4 дек',
        clientNames: 'Анна К.',
        moreCount: 0,
        calendarUrl:
          'https://klendo.by/app/locations/loc/calendar?date=2026-12-04',
      });
      expect(text(named.html)).toContain('Клиент: Анна К.');
    });

    it('schedule ending: the masters with their last shift', () => {
      const lines = [
        { name: 'Ольга', dayLabel: '11 дек' },
        { name: 'Дмитрий', dayLabel: '11 дек' },
      ];
      const many = renderer.render(EmailTemplate.STAFF_SCHEDULE_ENDING, {
        ...staff,
        variant: 'MANY',
        names: 'Ольга, Дмитрий',
        moreCount: 0,
        dayLabel: '11 дек',
        staff: lines,
        scheduleUrl: 'https://klendo.by/app/locations/loc/staff',
      });
      expect(many.subject).toBe('Заканчивается график: Ольга, Дмитрий');
      expect(text(many.html)).toContain('Ольга последняя смена 11 дек');
      expect(text(many.html)).toContain('Перейти к сотрудникам');
      const own = renderer.render(EmailTemplate.STAFF_SCHEDULE_ENDING, {
        ...staff,
        variant: 'OWN',
        names: 'Ольга',
        moreCount: 0,
        dayLabel: '11 дек',
        staff: lines.slice(0, 1),
        scheduleUrl:
          'https://klendo.by/app/locations/loc/staff/s-olga?tab=shifts',
      });
      expect(own.subject).toBe('Ваш график заканчивается 11 дек');
      expect(text(own.html)).toContain('Открыть график');
      const more = renderer.render(EmailTemplate.STAFF_SCHEDULE_ENDING, {
        ...staff,
        variant: 'MANY',
        names: 'Анна, Ольга, Дмитрий',
        moreCount: 2,
        dayLabel: '11 дек',
        staff: lines,
        scheduleUrl: 'https://klendo.by/app/locations/loc/staff',
      });
      expect(more.subject).toBe(
        'Заканчивается график: Анна, Ольга, Дмитрий и ещё 2',
      );
    });

    it('SMS balance: the days left and what is left', () => {
      const days = renderer.render(EmailTemplate.STAFF_SMS_BALANCE_LOW, {
        ...staff,
        variant: 'DAYS',
        daysLeft: 5,
        balance: '210 SMS',
        settingsUrl: 'https://klendo.by/app/locations/loc/notifications',
      });
      expect(days.subject).toBe('SMS хватит примерно на 5 дней');
      expect(text(days.html)).toContain('Хватит примерно на 5 дней');
      expect(text(days.html)).toContain('Осталось: 210 SMS');
      expect(text(days.html)).toContain('Открыть настройки SMS');
      const soon = renderer.render(EmailTemplate.STAFF_SMS_BALANCE_LOW, {
        ...staff,
        variant: 'SOON',
        daysLeft: 0,
        balance: null,
        settingsUrl: 'https://klendo.by/app/locations/loc/notifications',
      });
      expect(soon.subject).toBe('SMS скоро закончатся');
      expect(text(soon.html)).not.toContain('Хватит примерно');
      expect(text(soon.html)).not.toContain('Осталось');
    });

    it('expiring certificates: how many, the balance and until when', () => {
      const many = renderer.render(EmailTemplate.STAFF_CERTIFICATES_EXPIRING, {
        ...staff,
        variant: 'MANY',
        count: 2,
        balance: '150,00 BYN',
        untilLabel: '18 дек',
        certificatesUrl: 'https://klendo.by/app/brands/brand/loyalty',
      });
      expect(many.subject).toBe('Сертификаты истекают: 2 до 18 дек');
      expect(text(many.html)).toContain('Сертификатов: 2');
      expect(text(many.html)).toContain('Общий остаток: 150,00 BYN');
      expect(text(many.html)).toContain('Действуют до: 18 дек');
      expect(text(many.html)).toContain('Открыть сертификаты');
      const one = renderer.render(EmailTemplate.STAFF_CERTIFICATES_EXPIRING, {
        ...staff,
        variant: 'ONE',
        count: 1,
        balance: '45,50 BYN',
        untilLabel: '18 дек',
        certificatesUrl: 'https://klendo.by/app/brands/brand/loyalty',
      });
      expect(one.subject).toBe('Сертификат истекает 18 дек');
      expect(text(one.html)).toContain('Действует до: 18 дек');
      expect(text(one.html)).not.toContain('Сертификатов');
    });
  });

  describe('client booking emails', () => {
    const text = (html: string) =>
      html
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const client = {
      brandName: 'Салон',
      clientFirstName: 'Анна',
      serviceTitle: 'Стрижка',
      performers: [{ label: 'Мастер', names: 'Мария' }],
      personNames: 'Мария',
      startAt: new Date('2026-11-14T12:00:00Z'),
      endAt: new Date('2026-11-14T13:00:00Z'),
      timezone: 'Europe/Minsk',
      locationAddress: 'Минск, ул. Ленина, 1',
      locationPhone: '+375291234567',
      manageLink: 'https://example.test/booking/manage#token=t',
    };

    it('labels every kind of performer in the details', () => {
      const email = renderer.render(EmailTemplate.BOOKING_STATUS_CHANGED, {
        ...client,
        performers: [
          { label: 'Мастер', names: 'Мария' },
          { label: 'Стол', names: 'Пул 3' },
        ],
        status: 'RESCHEDULED',
        variant: 'RESCHEDULED',
        previousStartAt: new Date('2026-11-13T09:00:00Z'),
        cancellationReason: null,
      });
      expect(text(email.html)).toContain('Мастер Мария');
      expect(text(email.html)).toContain('Стол Пул 3');
    });

    it('names only people in a review request', () => {
      const request = { ...client, startAt: client.startAt };
      const withPerson = renderer.render(EmailTemplate.REVIEW_REQUEST, request);
      expect(text(withPerson.html)).toContain('Стрижка · Мария');
      const onResource = renderer.render(EmailTemplate.REVIEW_REQUEST, {
        ...request,
        personNames: '',
      });
      expect(text(onResource.html)).toContain('Стрижка');
      expect(text(onResource.html)).not.toContain('Стрижка ·');
    });

    it('tells which way a booking moved', () => {
      const email = renderer.render(EmailTemplate.BOOKING_STATUS_CHANGED, {
        ...client,
        status: 'RESCHEDULED',
        variant: 'RESCHEDULED',
        previousStartAt: new Date('2026-11-13T09:00:00Z'),
        cancellationReason: null,
      });
      expect(email.subject).toBe('Запись перенесена на сб, 14 ноября в 15:00');
      expect(email.html).toContain('>Запись перенесена</h1>');
      expect(email.html).toContain('<s>пятница, 13 ноября в 12:00</s>');
      expect(email.html).toContain(
        `href="${Handlebars.escapeExpression(client.manageLink)}"`,
      );
    });

    it('sends a cancellation with the reason and the salon phone but nothing to manage', () => {
      const email = renderer.render(EmailTemplate.BOOKING_STATUS_CHANGED, {
        ...client,
        status: 'CANCELLED',
        variant: 'CANCELLED',
        previousStartAt: null,
        cancellationReason: 'Мастер заболел',
        manageLink: null,
      });
      expect(email.subject).toBe('Запись отменена - сб, 14 ноября в 15:00');
      expect(email.html).toContain('Мастер заболел');
      expect(email.html).toContain('+375291234567');
      expect(email.html).not.toContain('Перенести или отменить');
      expect(email.html).toContain('>Позвонить нам</a>');
    });

    it('offers to move or cancel only while the guest can, else opens the booking', () => {
      const open = renderer.render(EmailTemplate.BOOKING_CONFIRMED, {
        ...client,
        canChange: true,
      });
      expect(open.html).toContain('>Перенести или отменить</a>');
      expect(text(open.html)).toContain(
        'перенесите или отмените запись по кнопке',
      );
      const locked = renderer.render(EmailTemplate.BOOKING_CONFIRMED, {
        ...client,
        canChange: false,
      });
      expect(locked.html).not.toContain('Перенести или отменить');
      expect(locked.html).toContain('>Открыть запись</a>');
      expect(text(locked.html)).toContain(
        'Чтобы перенести или отменить запись, свяжитесь с нами.',
      );
    });

    it('tells the guest a move waits for the salon', () => {
      const email = renderer.render(EmailTemplate.BOOKING_STATUS_CHANGED, {
        ...client,
        status: 'RESCHEDULED_PENDING',
        variant: 'RESCHEDULED_PENDING',
        previousStartAt: new Date('2026-11-13T09:00:00Z'),
        cancellationReason: null,
        canChange: true,
      });
      expect(email.html).toContain('Ожидает подтверждения');
      expect(text(email.html)).toContain('Когда подтвердим его');
      expect(email.html).toContain('>Перенести или отменить</a>');
    });

    it('names the new trainer of a group session at the same time', () => {
      const email = renderer.render(EmailTemplate.BOOKING_STATUS_CHANGED, {
        ...client,
        status: 'STAFF_CHANGED',
        variant: 'STAFF_CHANGED',
        struck: false,
        previousStartAt: null,
        cancellationReason: null,
        canChange: true,
      });
      expect(email.subject).toBe('Замена на занятии - сб, 14 ноября в 15:00');
      expect(email.html).toContain('>Занятие проведёт Мария</h1>');
      expect(email.html).not.toContain('line-through');
    });

    it('a session cancelled with everybody in it: apologises, names the reason, strikes the time', () => {
      const email = renderer.render(EmailTemplate.BOOKING_STATUS_CHANGED, {
        ...client,
        status: 'SESSION_CANCELLED',
        variant: 'SESSION_CANCELLED',
        struck: true,
        previousStartAt: null,
        cancellationReason: 'Тренер заболел',
        manageLink: null,
      });
      expect(email.subject).toBe('Занятие отменено - сб, 14 ноября в 15:00');
      expect(text(email.html)).toContain('Извините, занятие не состоится.');
      expect(email.html).toContain('Тренер заболел');
      expect(email.html).toContain('line-through');
    });

    it('a series: the schedule, the first day, who leads it and the last day when there is one', () => {
      const series = {
        brandName: 'Салон',
        variant: 'SERIES_ENROLLED',
        locationId: 'loc',
        clientFirstName: 'Вера',
        serviceTitle: 'Хатха-йога',
        schedule: 'по четвергам в 19:00',
        fromStartAt: new Date('2026-12-17T16:00:00Z'),
        endsOn: new Date('2027-03-03T21:00:00Z'),
        staffLabel: 'Тренер',
        staffName: 'Анна Соколова',
        reason: null,
        link: 'https://example.test/b/studio',
        timezone: 'Europe/Minsk',
        over: false,
      };
      const enrolled = renderer.render(EmailTemplate.GROUP_SERIES, series);
      expect(enrolled.subject).toBe('Вы записаны на «Хатха-йога»');
      expect(text(enrolled.html)).toContain('По четвергам в 19:00');
      expect(text(enrolled.html)).toMatch(/С какого дня Четверг, 17 декабря/i);
      expect(text(enrolled.html)).toContain('До какого дня 4 марта');
      expect(text(enrolled.html)).toContain('Тренер Анна Соколова');
      expect(enrolled.html).not.toContain(series.link);

      const ended = renderer.render(EmailTemplate.GROUP_SERIES, {
        ...series,
        variant: 'SERIES_ENDED',
        over: true,
        endsOn: null,
        reason: 'Тренер уезжает',
      });
      expect(ended.subject).toBe('Занятия отменены: «Хатха-йога»');
      expect(text(ended.html)).toContain('Тренер уезжает');
      expect(text(ended.html)).not.toContain('Анна Соколова');
      expect(ended.html).toContain('>Выбрать другое время</a>');
      const noPage = renderer.render(EmailTemplate.GROUP_SERIES, {
        ...series,
        variant: 'SERIES_LEFT',
        over: true,
        endsOn: null,
        link: null,
      });
      expect(text(noPage.html)).not.toContain('Записаться снова');
    });

    it('confirms a guest cancellation without anything to manage', () => {
      const email = renderer.render(EmailTemplate.BOOKING_STATUS_CHANGED, {
        ...client,
        status: 'CANCELLED_BY_CLIENT',
        variant: 'CANCELLED_BY_CLIENT',
        previousStartAt: null,
        cancellationReason: null,
        manageLink: null,
      });
      expect(email.subject).toBe('Запись отменена - сб, 14 ноября в 15:00');
      expect(email.html).toContain('>Вы отменили запись</h1>');
      expect(email.html).not.toContain('К сожалению');
      expect(email.html).not.toContain('Открыть запись');
    });

    it('leaves out the address and phone rows when the location has none', () => {
      const email = renderer.render(EmailTemplate.BOOKING_CONFIRMED, {
        ...client,
        locationAddress: null,
        locationPhone: null,
      });
      expect(email.subject).toBe('Запись подтверждена - сб, 14 ноября в 15:00');
      expect(email.html).not.toContain('Адрес');
      expect(email.html).not.toContain('>Телефон</td>');
    });
  });

  describe('billing emails', () => {
    const billing = {
      brandName: 'Салон <Лето>',
      recipientFirstName: 'Ольга',
      timezone: 'Europe/Minsk',
      actionLink: 'https://klendo.by/app/brands/b1/billing',
    };

    it('sends billing emails from Klendo and names the brand in the text', () => {
      const email = renderer.render(EmailTemplate.SUBSCRIPTION_TRIAL_ENDING, {
        ...billing,
        daysLeft: 7,
        planName: 'Мастер',
        suggestedPlan: true,
        lastDay: new Date('2026-12-13T12:00:00Z'),
      });
      expect(email.subject).toBe('Пробный период закончится через 7 дней');
      expect(email.html).toContain('Салон &lt;Лето&gt;');
      expect(email.html).not.toContain('Салон <Лето>');
      expect(email.html).toContain('Рекомендуем');
      expect(email.html).toContain('Мастер');
      expect(email.html).toContain('13 декабря');
      expect(email.html).toContain('>Выбрать тариф</a>');
      expect(email.html).toContain(`href="${billing.actionLink}"`);
      expect(email.html).toContain('support@klendo.by');
    });

    it('no standard plan fits: the manager writes first, the owner may leave a request', () => {
      const email = renderer.render(EmailTemplate.SUBSCRIPTION_TRIAL_ENDING, {
        ...billing,
        variant: 'DISCUSS',
        daysLeft: 3,
        actionLink: `${billing.actionLink}?request=custom-plan`,
      });
      expect(email.html).toContain('Менеджер подберёт условия тарифа «Сеть»');
      expect(email.html).toContain('>Оставить заявку</a>');
      expect(email.html).toContain('request&#x3D;custom-plan');
      expect(email.html).not.toContain('sales@klendo.by');
      expect(email.html).not.toContain('mailto:');
    });

    it('an open «Сеть» request: the invoice comes to this email', () => {
      const email = renderer.render(EmailTemplate.SUBSCRIPTION_TRIAL_ENDING, {
        ...billing,
        variant: 'REQUESTED',
        daysLeft: 3,
      });
      expect(email.html).toContain('Ваша заявка на тариф «Сеть» уже у нас');
      expect(email.html).toContain('>Открыть подписку</a>');
    });

    it.each([
      EmailTemplate.SUBSCRIPTION_TRIAL_ENDING,
      EmailTemplate.SUBSCRIPTION_PERIOD_ENDING,
      EmailTemplate.SUBSCRIPTION_ACCESS_ENDED,
      EmailTemplate.SUBSCRIPTION_ACCESS_LIMITED,
    ])('%s with an open request says that we have it', (template) => {
      const email = renderer.render(template, {
        ...billing,
        variant: 'PENDING',
        daysLeft: 1,
        paymentNumber: 'KL-000123',
      });
      expect(email.html).toContain('запрос на оплату уже у нас');
      expect(email.html).toContain('>Открыть запрос</a>');
      expect(email.html).toContain('KL-000123');
    });

    it.each([
      [undefined, 'спишем 59.00 BYN за Klendo', 'visa •• 4242'],
      ['INVOICE', 'Ждём оплату по счёту', 'ничего не спишем'],
      ['FAILED', 'Не получилось списать оплату', '>Оплатить</a>'],
      ['PRICE', 'Цена подписки Klendo изменится', 'Тариф подорожал'],
      ['AI', 'спишем 59.00 BYN за ИИ', '>Открыть пакет</a>'],
      ['AI_INVOICE', 'Ждём оплату по счёту за ИИ', 'Пакет ИИ скоро закончится'],
      ['AI_FAILED', 'за ИИ для клиентов', '>Оплатить</a>'],
      ['UNKNOWN', 'Не знаем, прошла ли оплата', 'ушли ли деньги'],
      ['AI_UNKNOWN', 'Не знаем, прошла ли оплата', 'ушли ли деньги'],
      ['AI_PRICE', 'Цена ИИ для клиентов', 'Пакет подорожал'],
      ['STOPPED', 'Автопродление Klendo отключено', 'По вашей просьбе'],
    ])('auto-renewal: %s', (variant, subject, text) => {
      const email = renderer.render(EmailTemplate.SUBSCRIPTION_RENEWAL, {
        ...billing,
        variant,
        amount: '59.00 BYN',
        card: 'visa •• 4242',
        chargeAt: new Date('2027-02-11T07:00:00Z'),
        stopReason: 'ADMIN',
      });
      expect(email.subject).toContain(subject);
      expect(email.html).toContain(text);
      expect(`${email.subject}${email.html}`).not.toMatch(
        /undefined|\{\{|subscription-renewal/,
      );
    });

    it('auto-renewal: the former owner gets no button', () => {
      const email = renderer.render(EmailTemplate.SUBSCRIPTION_RENEWAL, {
        ...billing,
        variant: 'CARD_FORGOTTEN',
        actionLink: '',
        stopReason: 'OWNER_CHANGED',
      });
      expect(email.html).toContain('Сменился владелец бизнеса');
      expect(email.html).not.toContain('Открыть подписку');
    });

    it.each([
      ['TRIAL', 'Пробные запросы к ИИ закончились'],
      ['REQUESTS', 'Запросы к ИИ на этот месяц закончились'],
    ])('the AI has stopped: %s', (variant, subject) => {
      const email = renderer.render(EmailTemplate.AI_STOPPED, {
        recipientFirstName: 'Анна',
        brandId: 'b',
        brandName: 'Локон',
        variant,
        actionLink: 'https://klendo.by/app/brands/b/billing',
      });
      expect(email.subject).toBe(subject);
      expect(email.html).toContain('Локон');
      expect(email.html).toContain('>Открыть подписку</a>');
    });

    it('the AI is paused: which feature, the limit and where to change it', () => {
      const email = renderer.render(EmailTemplate.AI_PAUSED, {
        feature: 'TEAM_ASSISTANT',
        limit: 10,
        actionLink: 'https://klendo.by/admin/settings',
      });
      expect(email.subject).toContain('ИИ на паузе до полуночи');
      expect(email.html).toContain('ИИ в боте для команды');
      expect(email.html).toContain('$10');
      expect(email.html).toContain('>Открыть настройки</a>');
    });

    it('the ceiling of the AI for clients: what stops and what goes on', () => {
      const email = renderer.render(EmailTemplate.AI_PAUSED, {
        feature: 'CLIENT_BOOKING',
        variant: 'TRIALS_PAUSED',
        limit: 20,
        actionLink: 'https://klendo.by/admin/settings',
      });
      expect(email.subject).toContain('половина дневного лимита');
      expect(email.html).toContain('ИИ для клиентов');
      expect(email.html).toContain('$20');
      expect(email.html).toContain('платные работают как обычно');
    });

    it('a request for the AI for clients shows the pack, not a plan', () => {
      const email = renderer.render(
        EmailTemplate.SUBSCRIPTION_PAYMENT_REQUESTED,
        {
          ...billing,
          variant: 'AI',
          paymentNumber: 'KL-000124',
          planName: null,
          dialogs: 150,
          billingPeriod: 'MONTH',
          amount: '29.00 BYN',
        },
      );
      expect(email.subject).toBe('Запрос KL-000124 на ИИ для клиентов');
      expect(email.html).toContain('Диалогов в месяц');
      expect(email.html).not.toContain('Тариф');
    });

    it('confirms a payment request with the fixed amount', () => {
      const email = renderer.render(
        EmailTemplate.SUBSCRIPTION_PAYMENT_REQUESTED,
        {
          ...billing,
          paymentNumber: 'KL-000123',
          planName: 'Команда',
          billingPeriod: 'YEAR',
          amount: '590.00 BYN',
          expiresAt: new Date('2026-11-20T12:00:00Z'),
        },
      );
      expect(email.subject).toBe('Запрос KL-000123 на оплату Klendo');
      expect(email.html).toContain('Счёт пришлём на почту');
      expect(email.html).toContain('590.00 BYN');
      expect(email.html).toContain('Год');
      expect(email.html).toContain('20 ноября');
      expect(email.html).not.toContain('sales@klendo.by');
    });

    it('leaves out empty rows', () => {
      const email = renderer.render(
        EmailTemplate.SUBSCRIPTION_PAYMENT_REQUESTED,
        {
          ...billing,
          paymentNumber: 'KL-000124',
        },
      );
      expect(email.html).not.toContain('>Сумма</td>');
    });

    it('tells the admin why online money bought nothing, the owner only that we are on it', () => {
      const data = {
        ...billing,
        paymentNumber: 'KL-000123',
        amount: '39.00 BYN',
      };
      const admin = renderer.render(EmailTemplate.ADMIN_ONLINE_MONEY, {
        ...data,
        notAppliedReason: 'SECOND_PAYMENT',
      });
      expect(admin.subject).toBe(
        'Деньги не засчитаны, KL-000123: Салон <Лето>',
      );
      expect(admin.html).toContain('Этот платёж уже оплачен');
      const dispute = renderer.render(EmailTemplate.ADMIN_ONLINE_MONEY, {
        ...data,
        variant: 'DISPUTED',
      });
      expect(dispute.html).toContain('Клиент оспорил оплату в банке');
      expect(dispute.html).not.toContain('Причина');
      for (const variant of ['TEST_MONEY', 'SUSPENDED', 'REFUNDED_OUTSIDE']) {
        const { subject, html } = renderer.render(
          EmailTemplate.ADMIN_ONLINE_MONEY,
          { ...data, variant },
        );
        expect(subject).toContain('KL-000123');
        expect(`${subject}${html}`).not.toMatch(/undefined|email\.|billing\./);
      }
      const owner = renderer.render(
        EmailTemplate.SUBSCRIPTION_MONEY_HELD,
        data,
      );
      expect(owner.html).toContain('Платить ещё раз не нужно');
      expect(owner.html).toContain('39.00 BYN');
    });

    it('names the new last day in the subject of a received payment', () => {
      const email = renderer.render(
        EmailTemplate.SUBSCRIPTION_PAYMENT_RECEIVED,
        {
          ...billing,
          lastDay: new Date('2027-12-13T12:00:00Z'),
          planName: 'Мастер',
          billingPeriod: 'YEAR',
        },
      );
      expect(email.subject).toContain('Klendo оплачен до');
      expect(email.subject).toContain('13 декабря');
    });

    it('shows the owner to the admin of a new request', () => {
      const email = renderer.render(
        EmailTemplate.ADMIN_SUBSCRIPTION_PAYMENT_REQUESTED,
        {
          ...billing,
          recipientFirstName: null,
          actionLink: 'https://klendo.by/admin/payments?search=KL-000123',
          paymentNumber: 'KL-000123',
          ownerEmail: 'owner@example.test',
          comment: 'Позвоните после 18:00',
        },
      );
      expect(email.subject).toBe('Новая заявка KL-000123: Салон <Лето>');
      expect(email.html).toContain('owner@example.test');
      expect(email.html).toContain('Позвоните после 18:00');
      expect(email.html).toContain('search&#x3D;KL-000123');
    });

    const customPlan = {
      ...billing,
      recipientFirstName: null,
      actionLink: 'https://klendo.by/admin/businesses/b1?tab=subscription',
      ownerName: 'Анна Петрова',
      ownerEmail: 'anna@example.test',
      ownerPhone: '+375291234567',
      staffCount: 7,
      locationCount: 2,
      lastDay: new Date('2026-12-13T12:00:00Z'),
    };

    it('shows the owner and the team to the admin of a «Сеть» request', () => {
      const email = renderer.render(EmailTemplate.ADMIN_CUSTOM_PLAN_REQUESTED, {
        ...customPlan,
        comment: '12 мастеров к весне',
      });
      expect(email.subject).toBe('Заявка на «Сеть»: Салон <Лето>');
      expect(email.html).toContain('Владелец бренда оставил заявку');
      for (const text of [
        'Анна Петрова',
        'anna@example.test',
        '+375291234567',
        '>7</td>',
        '>2</td>',
        '13 декабря',
        '12 мастеров к весне',
        '>Открыть подписку</a>',
      ])
        expect(email.html).toContain(text);
    });

    it('asks the admin to write first when the brand needs «Сеть»', () => {
      const email = renderer.render(EmailTemplate.ADMIN_CUSTOM_PLAN_REQUESTED, {
        ...customPlan,
        variant: 'NEEDED',
      });
      expect(email.subject).toBe('Салон <Лето> нужна «Сеть»');
      expect(email.html).toContain('Бренду нужна «Сеть»');
      expect(email.html).toContain('Напишите владельцу и пришлите счёт');
      expect(email.html).not.toContain('>Комментарий</td>');
    });
  });

  describe('abonement expiring email', () => {
    const abonement = {
      brandName: 'Салон',
      recipientFirstName: 'Ольга',
      abonementName: 'Массаж спины x10',
      remaining: '3 визита',
      validUntil: '18 декабря 2026',
      validAt: 'Центр',
      link: 'https://klendo.by/b/salon',
    };

    it('shows the name, the visits left, the last day, where it works and the button', () => {
      const email = renderer.render(
        EmailTemplate.ABONEMENT_EXPIRING,
        abonement,
      );
      expect(email.subject).toBe('Абонемент: 3 визита до 18 декабря 2026');
      expect(email.html).toContain('Массаж спины x10');
      expect(email.html).toContain('3 визита');
      expect(email.html).toContain('Центр');
      expect(email.html).toContain('href="https://klendo.by/b/salon"');
      expect(email.html).toContain('Записаться');
      expect(email.html).toContain('>Ольга</strong>');
    });

    it('has no button when the location has no booking page', () => {
      const email = renderer.render(EmailTemplate.ABONEMENT_EXPIRING, {
        ...abonement,
        link: null,
      });
      expect(email.html).not.toContain('Записаться');
      expect(email.html).not.toContain('Если кнопка не работает');
    });

    it('the staff summary tells how many, the visits and until when', () => {
      const staff = {
        brandName: 'Салон',
        recipientFirstName: 'Анна',
        locationName: null,
        abonementsUrl: 'https://klendo.by/app/brands/brand/loyalty',
      };
      const many = renderer.render(EmailTemplate.STAFF_ABONEMENTS_EXPIRING, {
        ...staff,
        variant: 'MANY',
        count: 3,
        visits: 7,
        untilLabel: '18 дек',
      });
      expect(many.subject).toBe('Абонементы истекают: 3 до 18 дек');
      expect(many.html).toContain('Открыть абонементы');
      const one = renderer.render(EmailTemplate.STAFF_ABONEMENTS_EXPIRING, {
        ...staff,
        variant: 'ONE',
        count: 1,
        visits: 2,
        untilLabel: '18 дек',
      });
      expect(one.subject).toBe('Абонемент истекает 18 дек');
    });
  });

  describe('gift certificate emails', () => {
    const certificate = {
      brandName: 'Салон',
      recipientFirstName: 'Ольга',
      certificateName: 'Подарок 50',
      amount: '50 BYN',
      balance: '35 BYN',
      usedUp: false,
      validUntil: '24 мая 2027',
      code: 'K7M-4QX2',
      link: 'https://klendo.by/c/Ab3dE7kLm2',
      validAt: null,
    };

    it('the link email shows the face value, the code, the term and the button', () => {
      const email = renderer.render(
        EmailTemplate.CERTIFICATE_LINK,
        certificate,
      );
      expect(email.subject).toBe('Подарочный сертификат на 50 BYN');
      expect(email.html).toContain('K7M-4QX2');
      expect(email.html).toContain('24 мая 2027');
      expect(email.html).toContain('href="https://klendo.by/c/Ab3dE7kLm2"');
      expect(email.html).toContain('Открыть сертификат');
      expect(email.html).toContain('>Ольга</strong>');
    });

    it('greets without a name for an address that belongs to no client', () => {
      const email = renderer.render(EmailTemplate.CERTIFICATE_LINK, {
        ...certificate,
        recipientFirstName: null,
      });
      expect(email.html).toContain('Здравствуйте!');
    });

    it('lists the locations it is valid at, or says all of them', () => {
      const some = renderer.render(EmailTemplate.CERTIFICATE_LINK, {
        ...certificate,
        validAt: 'Центр, Север',
      });
      expect(some.html).toContain('Центр, Север');
      const all = renderer.render(EmailTemplate.CERTIFICATE_LINK, certificate);
      expect(all.html).toContain('Во всех филиалах');
    });

    it('the redeemed email shows the sum paid and the balance', () => {
      const email = renderer.render(EmailTemplate.CERTIFICATE_REDEEMED, {
        ...certificate,
        amount: '15 BYN',
      });
      expect(email.subject).toBe('Сертификатом оплачено 15 BYN');
      expect(email.html).toContain('15 BYN');
      expect(email.html).toContain('35 BYN');
      expect(email.html).toContain('Остаток можно потратить в следующий раз.');
    });

    it('the redeemed email thanks instead of pointing at the balance when nothing is left', () => {
      const email = renderer.render(EmailTemplate.CERTIFICATE_REDEEMED, {
        ...certificate,
        amount: '35 BYN',
        balance: '0 BYN',
        usedUp: true,
      });
      expect(email.html).toContain('Сертификат использован полностью.');
      expect(email.html).not.toContain('Остаток можно потратить');
    });

    it('the expiring email names the last day', () => {
      const email = renderer.render(
        EmailTemplate.CERTIFICATE_EXPIRING,
        certificate,
      );
      expect(email.subject).toBe('Сертификат действует до 24 мая 2027');
      expect(email.html).toContain('>Успейте потратить сертификат</h1>');
    });
  });

  describe('bonus emails', () => {
    const base = {
      brandName: 'Салон',
      recipientFirstName: 'Ольга',
      link: 'https://klendo.by/b/salon',
    };

    it('earned: the amount, the balance and its money value', () => {
      const email = renderer.render(EmailTemplate.BONUS_EARNED, {
        ...base,
        amount: '45 бонусов',
        balance: '320 бонусов',
        balanceMoney: '3,20 BYN',
      });
      expect(email.subject).toBe('Вам начислено 45 бонусов');
      expect(email.html).toContain('320 бонусов');
      expect(email.html).toContain('3,20 BYN');
      expect(email.html).toContain('href="https://klendo.by/b/salon"');
      expect(email.html).toContain('>Ольга</strong>');
    });

    it('earned without a money value and a booking page shows neither', () => {
      const email = renderer.render(EmailTemplate.BONUS_EARNED, {
        ...base,
        link: null,
        amount: '45 бонусов',
        balance: '320 бонусов',
        balanceMoney: null,
      });
      expect(email.html).not.toContain('Это примерно');
      expect(email.html).not.toContain('Записаться');
    });

    it('referral names the friend', () => {
      const email = renderer.render(EmailTemplate.BONUS_REFERRAL, {
        ...base,
        amount: '100 бонусов',
        friend: 'Мария',
        balance: '420 бонусов',
        balanceMoney: '4,20 BYN',
      });
      expect(email.subject).toBe('Дарим вам 100 бонусов за рекомендацию');
      expect(email.html).toContain('Мария');
    });

    it('expiring shows the balance and the burn day', () => {
      const email = renderer.render(EmailTemplate.BONUS_EXPIRING, {
        ...base,
        balance: '320 бонусов',
        balanceMoney: '3,20 BYN',
        date: '18 декабря 2026',
      });
      expect(email.subject).toBe('У вас 320 бонусов до 18 декабря 2026');
      expect(email.html).toContain('Успейте до 18 декабря 2026');
    });

    it('level up and level expiring show the level, the reward and the date', () => {
      const up = renderer.render(EmailTemplate.LEVEL_UP, {
        ...base,
        level: 'Золото',
        reward: 'скидка 5% на услуги',
        date: '18 декабря 2027',
      });
      expect(up.subject).toBe('Ваш новый уровень - Золото');
      expect(up.html).toContain('скидка 5% на услуги');
      const expiring = renderer.render(EmailTemplate.LEVEL_EXPIRING, {
        ...base,
        level: 'Золото',
        reward: 'скидка 5% на услуги',
        remaining: '120 BYN',
        date: '18 декабря 2027',
      });
      expect(expiring.subject).toBe(
        'Сохраните уровень Золото до 18 декабря 2027',
      );
      expect(expiring.html).toContain('120 BYN');
    });
  });
});
