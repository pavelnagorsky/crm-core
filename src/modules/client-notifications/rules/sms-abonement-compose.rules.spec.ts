import { SmsProviderKind } from '@prisma/client';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { composeAbonementSms } from './sms-abonement-compose.rules.js';

const draft = (link: string) => ({
  input: {
    accountId: 'a1',
    locationId: 'l1',
    phone: '+375291112233',
    clientName: 'Анна',
    values: {
      name: 'Массаж спины x10',
      visits: '3 визита',
      validUntil: '18.12.2026',
      link,
    },
  },
  template: SMS_DEFAULT_TEXTS.ABONEMENT_EXPIRING,
  salon: 'Лотос',
  values: {
    name: 'Массаж спины x10',
    visits: '3 визита',
    validUntil: '18.12.2026',
    link,
  },
  provider: SmsProviderKind.ROCKET_SMS,
  sender: 'Lotos',
  sendAt: new Date('2026-12-04T10:00:00.000Z'),
});

describe('composeAbonementSms', () => {
  it('renders the default text with the plural and the link', () => {
    const message = composeAbonementSms(draft('klendo.by/b/lotos') as never);
    expect(message.text).toBe(
      'Лотос: у вас 3 визита по абонементу «Массаж спины x10». Успейте до 18.12.2026: klendo.by/b/lotos',
    );
    expect(message).toMatchObject({
      kind: 'ABONEMENT_EXPIRING',
      accountId: 'a1',
      bookingId: null,
    });
  });

  it('drops the colon that led to a missing link', () => {
    expect(composeAbonementSms(draft('') as never).text).toBe(
      'Лотос: у вас 3 визита по абонементу «Массаж спины x10». Успейте до 18.12.2026',
    );
  });
});
