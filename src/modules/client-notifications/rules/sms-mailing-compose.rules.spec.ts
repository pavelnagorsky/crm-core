import { SmsMessageKind, SmsProviderKind } from '@prisma/client';
import { MailingSmsDraft } from '../interfaces/mailing-sms-draft.interface.js';
import { composeMailingSms, mailingServiceName } from './sms-mailing-compose.rules.js';

const SEND_AT = new Date('2026-12-13T08:00:00Z');

function draft(template: string, link = 'klendo.by/r/Ab3dE7k'): MailingSmsDraft {
  return {
    input: {
      kind: SmsMessageKind.MAILING_REPEAT,
      locationId: 'l1',
      clientId: 'c1',
      phone: '+375291112233',
      clientName: 'Анна Иванова',
      template,
      values: { clientName: ' Анна ', service: 'Стрижка', staff: 'Ольга' },
      linkCode: link ? 'Ab3dE7k' : null,
    },
    salon: 'Локон',
    link,
    provider: Object.values(SmsProviderKind)[0],
    sender: 'Lokon',
    sendAt: SEND_AT,
  };
}

describe('mailingServiceName', () => {
  it('keeps a short title and cuts a long one to 30 with «…»', () => {
    expect(mailingServiceName(' Стрижка ')).toBe('Стрижка');
    const cut = mailingServiceName('Я'.repeat(40));
    expect(cut).toHaveLength(30);
    expect(cut.endsWith('…')).toBe(true);
  });
});

describe('composeMailingSms', () => {
  it('fills the values and the link', () => {
    const sms = composeMailingSms(
      draft('{clientName}, пора повторить «{service}» у {staff} в {salon}. Записаться: {link}'),
    );
    expect(sms).toMatchObject({
      locationId: 'l1',
      bookingId: null,
      clientId: 'c1',
      kind: SmsMessageKind.MAILING_REPEAT,
      reminderKey: null,
      sendAt: SEND_AT,
      text: 'Анна, пора повторить «Стрижка» у Ольга в Локон. Записаться: klendo.by/r/Ab3dE7k',
    });
  });

  it('drops the colon that led to an empty link', () => {
    expect(composeMailingSms(draft('{clientName}, ждём вас. Записаться: {link}', '')).text).toBe(
      'Анна, ждём вас. Записаться',
    );
  });
});
