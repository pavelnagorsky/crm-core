import { SmsMessageKind, SmsProviderKind } from '@prisma/client';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { BonusSmsValues } from '../interfaces/bonus-sms-values.interface.js';
import { SmsBonusKind } from '../interfaces/sms-bonus-kind.interface.js';
import { composeBonusSms } from './sms-bonus-compose.rules.js';

const draft = (kind: SmsBonusKind, values: BonusSmsValues) => ({
  input: {
    kind,
    accountId: 'a1',
    locationId: 'l1',
    phone: '+375291112233',
    clientName: 'Анна',
    values,
  },
  template: SMS_DEFAULT_TEXTS[kind],
  salon: 'Лотос',
  provider: SmsProviderKind.ROCKET_SMS,
  sender: 'Lotos',
  sendAt: new Date('2026-12-04T10:00:00.000Z'),
});

describe('composeBonusSms', () => {
  it('renders the earned text', () => {
    const message = composeBonusSms(
      draft(SmsMessageKind.BONUS_EARNED, { amount: '3 бонуса', balance: '123', link: '' }),
    );
    expect(message.text).toBe(
      'Лотос: +3 бонуса, всего у вас 123. Ими можно оплатить часть следующего визита',
    );
    expect(message).toMatchObject({ kind: 'BONUS_EARNED', accountId: 'a1', bookingId: null });
  });

  it('keeps the link of the expiring text and drops the colon without one', () => {
    const values = { balanceText: '120 бонусов', date: '18.12.2026' };
    expect(
      composeBonusSms(draft(SmsMessageKind.BONUS_EXPIRING, { ...values, link: 'klendo.by/b/lotos' }))
        .text,
    ).toBe(
      'Лотос: ваши 120 бонусов сгорят 18.12.2026. Запишитесь и оплатите ими часть визита: klendo.by/b/lotos',
    );
    expect(composeBonusSms(draft(SmsMessageKind.BONUS_EXPIRING, { ...values, link: '' })).text).toBe(
      'Лотос: ваши 120 бонусов сгорят 18.12.2026. Запишитесь и оплатите ими часть визита',
    );
  });
});
