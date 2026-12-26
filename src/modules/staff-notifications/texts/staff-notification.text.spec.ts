import {
  BusinessType,
  ProductUnit,
  SmsMessageKind,
  SmsProviderKind,
  StaffNotificationKind,
  SubscriptionNoticeKind,
} from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import { StaffNotificationTextContext } from '../interfaces/staff-notification-text-context.interface.js';
import { staffNotificationText } from './staff-notification.text.js';

const Kind = StaffNotificationKind;

const context: StaffNotificationTextContext = {
  byClient: true,
  timezone: 'Europe/Minsk',
  now: new Date('2026-12-04T09:41:00Z'),
  terms: locationTerms({
    businessType: BusinessType.BEAUTY_SALON,
    personTerm: null,
    resourceTerm: null,
  }),
  units: {
    [ProductUnit.PIECE]: 'шт',
    [ProductUnit.GRAM]: 'г',
    [ProductUnit.KILOGRAM]: 'кг',
    [ProductUnit.MILLILITER]: 'мл',
    [ProductUnit.LITER]: 'л',
  },
  place: 'Центр',
};

const visit = {
  clientName: 'Анна К.',
  serviceTitle: 'маникюр',
  staffName: 'Ольга',
  resourceName: null,
  startAt: '2026-12-05T10:00:00.000Z',
  endAt: '2026-12-05T11:30:00.000Z',
  previousStartAt: null,
};

/** The text without its empty parts, spaces as typed. */
function text(
  data: StaffNotificationData,
  overrides: Partial<StaffNotificationTextContext> = {},
): Partial<TelegramCardText> {
  const card = staffNotificationText(data, { ...context, ...overrides });
  return JSON.parse(
    JSON.stringify(card, (_key, value: unknown) =>
      value === null || (Array.isArray(value) && !value.length)
        ? undefined
        : typeof value === 'string'
          ? value.replace(/\s/g, ' ')
          : value,
    ),
  ) as Partial<TelegramCardText>;
}

describe('staffNotificationText', () => {
  it('a visit: the day in words, the service with the master', () => {
    expect(text({ kind: Kind.BOOKING_CREATED, ...visit })).toEqual({
      tone: 'good',
      title: 'Новая запись',
      subject: 'Анна К.',
      when: 'Завтра, 5 декабря · 13:00-14:30',
      lines: ['Маникюр, мастер Ольга'],
      place: 'Центр',
    });
    expect(
      text(
        { kind: Kind.BOOKING_CREATED, ...visit },
        { now: new Date('2026-12-01T09:00:00Z') },
      ).when,
    ).toBe('Суббота, 5 декабря · 13:00-14:30');
  });

  it('a booking from the bot of the salon names Telegram', () => {
    expect(
      text({ kind: Kind.BOOKING_CREATED, ...visit, viaBot: true }).title,
    ).toBe('Новая запись из Telegram');
    expect(
      text({ kind: Kind.BOOKING_REQUESTED, ...visit, viaBot: true }).title,
    ).toBe('Из Telegram, ждёт подтверждения');
  });

  it('a request moved by the client: both times and what happens to the request', () => {
    expect(
      text({
        kind: Kind.BOOKING_CHANGED,
        ...visit,
        previousStartAt: '2026-12-05T11:00:00.000Z',
        awaitsConfirmation: true,
      }),
    ).toEqual({
      tone: 'wait',
      title: 'Перенесена клиентом, ждёт подтверждения',
      subject: 'Анна К.',
      changes: [
        { label: 'Было', value: '5 декабря, 14:00' },
        { label: 'Станет', value: '5 декабря, 13:00' },
        { label: 'Мастер', value: 'Ольга' },
      ],
      lines: ['маникюр'],
      place: 'Центр',
    });
  });

  it.each([
    [true, 'Отменена клиентом'],
    [false, 'Отменена'],
  ])('a cancel, by the client: %s', (byClient, title) => {
    expect(
      text({ kind: Kind.BOOKING_CANCELLED, ...visit }, { byClient }),
    ).toMatchObject({ tone: 'bad', title });
  });

  it.each<[string, StaffNotificationData, Partial<TelegramCardText>]>([
    [
      'a review',
      {
        kind: Kind.REVIEW_CREATED,
        rating: 4,
        clientName: 'Анна К.',
        serviceTitle: null,
        staffName: 'Ольга',
        startAt: null,
        endAt: null,
      },
      {
        tone: 'good',
        title: 'Новый отзыв',
        subject: 'Анна К.',
        when: '★★★★☆',
        place: 'Центр · мастер Ольга',
      },
    ],
    [
      'low stock',
      {
        kind: Kind.LOW_STOCK,
        products: [
          {
            name: 'Шампунь',
            unit: ProductUnit.PIECE,
            quantityOnHand: '2.000',
            reorderLevel: '5.000',
          },
        ],
      },
      {
        tone: 'wait',
        title: 'Заканчивается товар',
        subject: 'Шампунь',
        lines: ['Осталось 2 шт · минимум 5 шт'],
        place: 'Центр',
      },
    ],
    [
      'unanswered requests',
      {
        kind: Kind.REQUESTS_UNANSWERED,
        day: '2026-12-04',
        count: 3,
        clientNames: ['Анна К.', 'Олег П.'],
      },
      {
        tone: 'wait',
        title: 'Заявки без ответа',
        lines: ['3 заявки за 4 декабря', 'Анна К., Олег П. и ещё 1'],
        place: 'Центр',
      },
    ],
    [
      'an SMS that did not arrive',
      {
        kind: Kind.SMS_FAILED,
        smsKind: SmsMessageKind.REMINDER,
        ...visit,
      },
      {
        tone: 'bad',
        title: 'SMS не доставлена',
        subject: 'Анна К.',
        lines: ['Напоминание о записи на 5 декабря, 13:00'],
        place: 'Центр',
      },
    ],
    [
      'the SMS service',
      {
        kind: Kind.SMS_SERVICE_FAILED,
        smsProvider: SmsProviderKind.ROCKET_SMS,
        smsError: SmsServiceError.NO_MONEY,
      },
      {
        tone: 'bad',
        title: 'SMS-сервис не работает',
        subject: 'RocketSMS',
        lines: ['На балансе нет денег, SMS клиентам не уходят'],
        place: 'Центр',
      },
    ],
    [
      'the subscription',
      {
        kind: Kind.SUBSCRIPTION_NOTICE,
        notice: SubscriptionNoticeKind.TRIAL_ENDING,
        endsAt: '2026-12-10T21:00:00.000Z',
      },
      {
        tone: 'wait',
        title: 'Пробный период заканчивается',
        lines: ['До 11 декабря', 'Оплатите подписку, чтобы продолжить работу'],
        place: 'Центр',
      },
    ],
    [
      'certificates',
      {
        kind: Kind.CERTIFICATES_EXPIRING,
        count: 2,
        balance: '150',
        currency: 'BYN',
        until: '2026-12-18',
      },
      {
        tone: 'wait',
        title: 'Сертификаты скоро истекут',
        lines: ['2 сертификата до 18 декабря', 'Остаток 150,00 BYN'],
        place: 'Центр',
      },
    ],
  ])('%s', (_name, data, expected) => {
    expect(text(data)).toEqual(expected);
  });
});
